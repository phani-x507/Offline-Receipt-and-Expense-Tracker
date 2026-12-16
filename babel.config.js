module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Allows drizzle migrations (*.sql) to be imported as strings.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
