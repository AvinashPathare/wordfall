/**
 * jest-expo's own preset (jest-expo/jest-preset.js) already ships a
 * pnpm-aware `transformIgnorePatterns`: its allow-list includes the literal
 * `.pnpm` path segment specifically so packages nested under pnpm's
 * `node_modules/.pnpm/<name>@<version>/node_modules/<name>` layout still get
 * Babel-transformed (the naive upstream React Native pattern, which only
 * checks the text immediately after a single `node_modules/`, would
 * otherwise treat `.pnpm` itself as an unrecognized "third-party" package
 * name and skip transforming everything beneath it). `react-native-*`
 * packages (`react-native-reanimated`, `-screens`, `-safe-area-context`,
 * `-gesture-handler`, `-worklets`) also fall inside that allow-list because
 * the pattern matches on a leading `react-native` substring. No override
 * needed here — see H1's report for the empirical spike this relied on.
 */
module.exports = {
  preset: 'jest-expo',
};
