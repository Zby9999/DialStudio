export default {
  resolve: {
    alias: [
      { find: 'dialkit', replacement: './src/standin.ts' },
      { find: 'icons', replacement: './src/icons' },
      { replacement: './blank.css', find: 'dialkit/styles.css' }
    ],
  },
};
