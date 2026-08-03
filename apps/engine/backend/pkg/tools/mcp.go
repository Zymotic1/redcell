package tools

// MCP (Model Context Protocol) client — a dependency-free client for external tool servers
// exposed to agents as mcp.<server>.<tool>. Transport is Streamable HTTP (JSON-RPC 2.0 over
// HTTP POST, responses as application/json OR text/event-stream), implemented with the Go
// stdlib so no new module dependency is added to the fork. This is GLUE around best-in-breed
// public tools (Playwright, OWASP ZAP, Metasploit) — RedCell never re-implements the tools.
//
// Design mirrors the browser tool: bounded timeouts, response-size truncation, and failure
// isolation (a transport/tool error is returned as a "handled with error" string so the agent
// loop never crashes). Scope/authorization stays in the control plane; the network sandbox
// bounds egress. Treat tool descriptions and results as UNTRUSTED input.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	mcpProtocolVersion     = "2025-06-18"
	mcpDefaultTimeoutSecs  = 120
	mcpDefaultMaxRespBytes = 200_000
	// Tool names are namespaced mcp__<server>__<tool>. The separator MUST stay within the
	// OpenAI function-name charset ^[a-zA-Z0-9_-]+$ — dots are REJECTED by the API, so we use
	// a double underscore (tool/server names themselves use single underscores).
	mcpToolPrefix = "mcp__"
	mcpToolSep    = "__"
)

// MCPServerConfig declares one external MCP tool server. Loaded from the MCP_SERVERS JSON env
// var or the MCP_CONFIG_PATH file. Disabled + empty allowlist by default (feature off).
type MCPServerConfig struct {
	Name             string            `json:"name"`
	Enabled          bool              `json:"enabled"`
	URL              string            `json:"url"`
	Headers          map[string]string `json:"headers,omitempty"`           // e.g. Authorization for the server
	TimeoutSeconds   int               `json:"timeout_seconds,omitempty"`   // per-call timeout
	MaxResponseBytes int               `json:"max_response_bytes,omitempty"` // truncate tool output
	Allowlist        []string          `json:"allowlist,omitempty"`         // bare tool names permitted; empty = none
}

func (c MCPServerConfig) timeout() time.Duration {
	if c.TimeoutSeconds > 0 {
		return time.Duration(c.TimeoutSeconds) * time.Second
	}
	return mcpDefaultTimeoutSecs * time.Second
}

func (c MCPServerConfig) maxBytes() int {
	if c.MaxResponseBytes > 0 {
		return c.MaxResponseBytes
	}
	return mcpDefaultMaxRespBytes
}

// mcpToolDef is a tool discovered from a server's tools/list.
type mcpToolDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

// ---- JSON-RPC 2.0 envelopes ----

type mcpRPCRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id,omitempty"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type mcpRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type mcpRPCResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      int             `json:"id"`
	Result  json.RawMessage `json:"result"`
	Error   *mcpRPCError    `json:"error"`
}

// mcpClient is a single-server Streamable-HTTP client. Safe for concurrent use.
type mcpClient struct {
	cfg    MCPServerConfig
	http   *http.Client
	mu     sync.Mutex
	nextID int
	sessID string

	initOnce sync.Once
	initErr  error
}

func newMCPClient(cfg MCPServerConfig) *mcpClient {
	return &mcpClient{
		cfg:  cfg,
		http: &http.Client{Timeout: cfg.timeout() + 5*time.Second},
	}
}

// call sends one JSON-RPC request and returns the raw result. Handles both application/json
// and text/event-stream (SSE) responses and session-id capture/echo. Notifications (no id)
// return immediately with a nil result.
func (m *mcpClient) call(ctx context.Context, method string, params any, notification bool) (json.RawMessage, error) {
	m.mu.Lock()
	m.nextID++
	id := m.nextID
	sess := m.sessID
	m.mu.Unlock()

	reqEnv := mcpRPCRequest{JSONRPC: "2.0", Method: method, Params: params}
	if !notification {
		reqEnv.ID = id
	}
	body, err := json.Marshal(reqEnv)
	if err != nil {
		return nil, fmt.Errorf("marshal rpc: %w", err)
	}

	ctx, cancel := context.WithTimeout(ctx, m.cfg.timeout())
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.cfg.URL, bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("new request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if sess != "" {
		req.Header.Set("Mcp-Session-Id", sess)
	}
	for k, v := range m.cfg.Headers {
		req.Header.Set(k, v)
	}

	resp, err := m.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("http do: %w", err)
	}
	defer resp.Body.Close()

	// Capture/refresh the server-assigned session id (set on initialize).
	if sid := resp.Header.Get("Mcp-Session-Id"); sid != "" {
		m.mu.Lock()
		m.sessID = sid
		m.mu.Unlock()
	}

	if notification {
		// Fire-and-forget; server returns 202 Accepted with no body of interest.
		return nil, nil
	}

	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("server returned HTTP %d", resp.StatusCode)
	}

	ct := resp.Header.Get("Content-Type")
	var rpcResp *mcpRPCResponse
	if strings.Contains(ct, "text/event-stream") {
		rpcResp, err = readSSEResponse(resp.Body, id)
	} else {
		rpcResp, err = readJSONResponse(resp.Body)
	}
	if err != nil {
		return nil, err
	}
	if rpcResp == nil {
		return nil, fmt.Errorf("no rpc response for %s", method)
	}
	if rpcResp.Error != nil {
		return nil, fmt.Errorf("rpc error %d: %s", rpcResp.Error.Code, rpcResp.Error.Message)
	}
	return rpcResp.Result, nil
}

func readJSONResponse(r io.Reader) (*mcpRPCResponse, error) {
	var out mcpRPCResponse
	if err := json.NewDecoder(r).Decode(&out); err != nil {
		return nil, fmt.Errorf("decode json rpc: %w", err)
	}
	return &out, nil
}

// readSSEResponse scans an SSE stream for the JSON-RPC response with the matching id. Each
// event is one or more `data:` lines terminated by a blank line.
func readSSEResponse(r io.Reader, id int) (*mcpRPCResponse, error) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 8*1024*1024)
	var data strings.Builder
	flush := func() (*mcpRPCResponse, bool) {
		if data.Len() == 0 {
			return nil, false
		}
		payload := data.String()
		data.Reset()
		var out mcpRPCResponse
		if err := json.Unmarshal([]byte(payload), &out); err != nil {
			return nil, false // not a JSON-RPC response event; skip
		}
		if out.ID == id || out.Error != nil {
			return &out, true
		}
		return nil, false
	}
	for scanner.Scan() {
		line := scanner.Text()
		if line == "" { // end of one event
			if resp, ok := flush(); ok {
				return resp, nil
			}
			continue
		}
		if strings.HasPrefix(line, "data:") {
			data.WriteString(strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("read sse: %w", err)
	}
	if resp, ok := flush(); ok { // trailing event without blank line
		return resp, nil
	}
	return nil, fmt.Errorf("sse stream ended without a matching response")
}

// ensureInit performs the MCP initialize handshake once per client.
func (m *mcpClient) ensureInit(ctx context.Context) error {
	m.initOnce.Do(func() {
		params := map[string]any{
			"protocolVersion": mcpProtocolVersion,
			"capabilities":    map[string]any{},
			"clientInfo":      map[string]any{"name": "redcell-pentagi", "version": "1"},
		}
		if _, err := m.call(ctx, "initialize", params, false); err != nil {
			m.initErr = err
			return
		}
		// Best-effort initialized notification; ignore its error.
		_, _ = m.call(ctx, "notifications/initialized", map[string]any{}, true)
	})
	return m.initErr
}

// listTools discovers the tools a server exposes.
func (m *mcpClient) listTools(ctx context.Context) ([]mcpToolDef, error) {
	if err := m.ensureInit(ctx); err != nil {
		return nil, err
	}
	raw, err := m.call(ctx, "tools/list", map[string]any{}, false)
	if err != nil {
		return nil, err
	}
	var out struct {
		Tools []mcpToolDef `json:"tools"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("decode tools/list: %w", err)
	}
	return out.Tools, nil
}

// callTool invokes one tool and returns its concatenated text content (truncated).
func (m *mcpClient) callTool(ctx context.Context, toolName string, args json.RawMessage) (string, error) {
	if err := m.ensureInit(ctx); err != nil {
		return "", err
	}
	if len(args) == 0 || strings.TrimSpace(string(args)) == "" {
		args = json.RawMessage("{}")
	}
	params := struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}{Name: toolName, Arguments: args}

	raw, err := m.call(ctx, "tools/call", params, false)
	if err != nil {
		return "", err
	}
	var res struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		IsError bool `json:"isError"`
	}
	if err := json.Unmarshal(raw, &res); err != nil {
		return "", fmt.Errorf("decode tools/call: %w", err)
	}
	var sb strings.Builder
	for _, c := range res.Content {
		if c.Text != "" {
			if sb.Len() > 0 {
				sb.WriteString("\n")
			}
			sb.WriteString(c.Text)
		}
	}
	out := sb.String()
	if max := m.cfg.maxBytes(); len(out) > max {
		out = out[:max] + "\n…[truncated]"
	}
	if res.IsError {
		return "tool reported an error:\n" + out, nil
	}
	return out, nil
}
