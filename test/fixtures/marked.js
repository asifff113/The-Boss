// Marks every text that went through the app's one way to show text, so a test
// can tell it from a string that was written straight into a screen.
const { translate } = require("../../app/i18n");
// A problem that was worded once can pass through again on its way to the bar.
const marked = (text, values) =>
  text.startsWith("«") ? text : "«" + translate(text, values) + "»";
module.exports = { marked };
