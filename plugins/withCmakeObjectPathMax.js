const { withAppBuildGradle } = require("expo/config-plugins");

const CMAKE_OBJECT_PATH_MAX = 250;
const ARGUMENT = `-DCMAKE_OBJECT_PATH_MAX=${CMAKE_OBJECT_PATH_MAX}`;
const ANCHOR = '        buildConfigField "String", "REACT_NATIVE_RELEASE_LEVEL"';

module.exports = function withCmakeObjectPathMax(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("The CMake path-length plugin requires Groovy app/build.gradle.");
    }

    const { contents } = config.modResults;
    if (contents.includes(ARGUMENT)) return config;

    if (!contents.includes(ANCHOR)) {
      throw new Error("Could not find the defaultConfig insertion point for CMake arguments.");
    }

    config.modResults.contents = contents.replace(
      ANCHOR,
      `        externalNativeBuild { cmake { arguments "${ARGUMENT}" } }\n${ANCHOR}`,
    );
    return config;
  });
};
