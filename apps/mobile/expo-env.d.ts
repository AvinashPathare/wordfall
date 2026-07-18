/// <reference types="expo/types" />

// This file provides the ambient `expo/types` reference (JSX namespace,
// `process.env` typings, etc.) that `expo customize` would otherwise
// generate on first `expo start`. Hand-committed here (this machine never
// runs `expo start` interactively) rather than left for `expo` to write —
// see apps/mobile/tsconfig.json's "include".

// `__DEV__` is injected as a runtime global by Metro/Hermes (and by
// jest-expo's test environment) but isn't declared by any .d.ts reachable
// from this project's installed SDK 57 packages (checked `expo/types`,
// `expo-modules-core/types`, and `react-native`'s own types) — declared
// here so app code can use the idiomatic RN dev-only check without an
// `any`/`@ts-expect-error` escape hatch.
declare const __DEV__: boolean;
