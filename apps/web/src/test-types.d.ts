// Brings jest-dom's matcher augmentations into the tsc program (applied at runtime
// via vitest.setup.ts). Keeps typecheck aware of toHaveClass/toBeInTheDocument/etc.
import '@testing-library/jest-dom/vitest';
