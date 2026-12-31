// Wide, combining and control characters, which break the layout most often.
const chinski = '你好,世界';
const emoji = '👩‍💻 🚀 🇵🇱 ✅';
const polski = 'zażółć gęślą jaźń';
const laczony = 'é kontra é';
const sterujace = 'przed[2J[31mpo'; // must not clear the screen
const tabulator = 'a	b';
export const wszystko = [chinski, emoji, polski, laczony, sterujace, tabulator];
