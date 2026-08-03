package tools

// mcpManager owns the configured MCP tool servers and exposes their allowlisted tools to the
// agent as dynamic llms.FunctionDefinitions named mcp.<server>.<tool>. It is built once per
// flow (in NewFlowToolsExecutor) and consumed by the per-agent executors (pentester/assistant),
// which append the available MCP defs/handlers alongside the native tools. Safe defaults:
// servers must be explicitly enabled and each tool must be on the server's allowlist, so an
// unconfigured deployment exposes nothing.

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/sirupsen/logrus"
	"github.com/vxcontrol/langchaingo/llms"

	"pentagi/pkg/config"
)

type mcpManager struct {
	clients map[string]*mcpClient // by server name, enabled servers only
	allow   map[string][]string   // server name → allowlisted bare tool names

	mu        sync.Mutex
	discovered map[string][]mcpToolDef // server name → discovered+allowlisted tools (cache)
}

// newMCPManager parses the MCP configuration (MCP_SERVERS JSON env or the MCP_CONFIG_PATH file)
// and builds a client per ENABLED server. Returns an empty (inert) manager when nothing is
// configured — the feature is off by default.
func newMCPManager(cfg *config.Config) *mcpManager {
	m := &mcpManager{
		clients:    map[string]*mcpClient{},
		allow:      map[string][]string{},
		discovered: map[string][]mcpToolDef{},
	}
	for _, sc := range parseMCPConfigs(cfg) {
		if !sc.Enabled || sc.Name == "" || sc.URL == "" || strings.Contains(sc.Name, mcpToolSep) {
			continue // disabled, malformed, or a name that would break mcp__<server>__<tool> parsing
		}
		m.clients[sc.Name] = newMCPClient(sc)
		m.allow[sc.Name] = sc.Allowlist
	}
	return m
}

func parseMCPConfigs(cfg *config.Config) []MCPServerConfig {
	raw := ""
	if strings.TrimSpace(cfg.MCPServers) != "" {
		raw = cfg.MCPServers
	} else if cfg.MCPConfigPath != "" {
		b, err := os.ReadFile(cfg.MCPConfigPath)
		if err != nil {
			logrus.WithError(err).WithField("path", cfg.MCPConfigPath).Warn("mcp: cannot read config file")
			return nil
		}
		raw = string(b)
	}
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var list []MCPServerConfig
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		logrus.WithError(err).Warn("mcp: cannot parse server config (expected JSON array)")
		return nil
	}
	return list
}

// isEnabledForFlow reports whether a server is enabled and (when a per-flow filter is given)
// within that filter. A nil filter means "all enabled servers" (P1 default; P2 narrows it).
func (m *mcpManager) isEnabledForFlow(server string, flowFilter []string) bool {
	if _, ok := m.clients[server]; !ok {
		return false
	}
	if flowFilter == nil {
		return true
	}
	for _, s := range flowFilter {
		if s == server {
			return true
		}
	}
	return false
}

func allowed(name string, allowlist []string) bool {
	for _, a := range allowlist {
		if a == name {
			return true
		}
	}
	return false
}

// discover lists a server's tools once and caches the allowlisted subset.
func (m *mcpManager) discover(ctx context.Context, server string) []mcpToolDef {
	m.mu.Lock()
	if cached, ok := m.discovered[server]; ok {
		m.mu.Unlock()
		return cached
	}
	client := m.clients[server]
	allowlist := m.allow[server]
	m.mu.Unlock()

	if client == nil {
		return nil
	}
	tools, err := client.listTools(ctx)
	if err != nil {
		logrus.WithContext(ctx).WithError(err).WithField("mcp_server", server).
			Warn("mcp: tool discovery failed; server inert this run")
		m.mu.Lock()
		m.discovered[server] = nil // cache the miss so we don't hammer a down server
		m.mu.Unlock()
		return nil
	}
	kept := make([]mcpToolDef, 0, len(tools))
	for _, t := range tools {
		if allowed(t.Name, allowlist) {
			kept = append(kept, t)
		}
	}
	m.mu.Lock()
	m.discovered[server] = kept
	m.mu.Unlock()
	logrus.WithContext(ctx).WithFields(logrus.Fields{
		"mcp_server": server, "discovered": len(tools), "allowed": len(kept),
	}).Info("mcp: tools discovered")
	return kept
}

// Definitions returns the available (enabled ∩ flowFilter ∩ discovered ∩ allowlisted) tools as
// dynamic function definitions named mcp.<server>.<tool>.
func (m *mcpManager) Definitions(ctx context.Context, flowFilter []string) []llms.FunctionDefinition {
	if len(m.clients) == 0 {
		return nil
	}
	var defs []llms.FunctionDefinition
	for server := range m.clients {
		if !m.isEnabledForFlow(server, flowFilter) {
			continue
		}
		for _, t := range m.discover(ctx, server) {
			schema := t.InputSchema
			if schema == nil {
				schema = map[string]any{"type": "object"}
			}
			defs = append(defs, llms.FunctionDefinition{
				Name:        mcpToolPrefix + server + mcpToolSep + t.Name,
				Description: t.Description,
				Parameters:  schema,
			})
		}
	}
	return defs
}

// Handler returns an ExecutorHandler for a mcp.<server>.<tool> function. Errors are isolated
// (returned as a "handled with error" string, nil error) so a tool/transport failure never
// aborts the agent loop — mirroring the browser tool.
func (m *mcpManager) Handler(fullName string) ExecutorHandler {
	return func(ctx context.Context, name string, args json.RawMessage) (string, error) {
		server, tool, ok := splitMCPName(fullName)
		if !ok {
			return "", fmt.Errorf("invalid mcp tool name: %s", fullName)
		}
		m.mu.Lock()
		client := m.clients[server]
		m.mu.Unlock()
		if client == nil {
			return fmt.Sprintf("mcp tool '%s' unavailable: server %q not configured", fullName, server), nil
		}
		out, err := client.callTool(ctx, tool, args)
		if err != nil {
			logrus.WithContext(ctx).WithError(err).WithField("mcp_tool", fullName).
				Warn("mcp tool error swallowed")
			return fmt.Sprintf("mcp tool '%s' handled with error: %v", fullName, err), nil
		}
		return out, nil
	}
}

// splitMCPName parses "mcp__<server>__<tool>" → (server, tool). Server names never contain the
// "__" separator (enforced at load); the tool part may, so we split on the FIRST separator.
func splitMCPName(fullName string) (server, tool string, ok bool) {
	rest, found := strings.CutPrefix(fullName, mcpToolPrefix)
	if !found {
		return "", "", false
	}
	server, tool, found = strings.Cut(rest, mcpToolSep)
	if !found || server == "" || tool == "" {
		return "", "", false
	}
	return server, tool, true
}
