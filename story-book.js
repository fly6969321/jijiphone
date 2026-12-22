// Mark only our own World Info entries. Other books may mention the phone
// or use HTML comments too. Keep them and the user's global WI scan intact.
export const bookHeader = (name) => '【咕叽Phone·正文｜' + name + '】';
export const bookEnd = '【/咕叽Phone】';
export const hasStoryBook = (s) => s.includes(bookHeader('手机事件总则')) && s.includes(bookEnd);
export const stripStoryBook = (s) => s.replace(/【咕叽Phone·正文｜[^】\n]+】[\s\S]*?【\/咕叽Phone】/g, '');
