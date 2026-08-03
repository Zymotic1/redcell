// Brings jest-dom's matcher augmentations into the tsc program (they're applied
// at runtime via vitest.setup.ts). Keeps typecheck aware of toHaveClass/etc.
import '@testing-library/jest-dom/vitest';
