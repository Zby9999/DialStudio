/* A stand-in for a DialKit browser build kept in the project (dialkit 2.x, global DialKit). Test fixture only. */
window.DialKit = { createDialRoot() {}, createDialKit() { throw new Error('the dialkit stand-in draws nothing'); } };
