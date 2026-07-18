// `babel-preset-expo` auto-detects `react-native-reanimated`/`react-native-worklets`
// in node_modules and wires their worklets Babel plugin itself (see
// babel-preset-expo/build/configs/expo.js) — nothing extra needed here.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo']],
  };
};
