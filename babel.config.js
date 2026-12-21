module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      // Reanimated v4 requires this plugin, and it must be placed last
      'react-native-worklets/plugin',
    ],
  };
};