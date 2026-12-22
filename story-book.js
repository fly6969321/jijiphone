// Mark only our own World Info entries. Other books may mention the phone
// or use HTML comments too. Keep them and the user's global WI scan intact.
export const oneEvent = '每楼最多一个手机事件，只选当下最推动剧情的一屏，没有实际事件就省略。选定同一机主、应用和场景。一个会话内连续的文字、图片、语音和回执合算一屏，同一帖及其评论、整张热搜榜也各算一屏。不要再切换应用、会话或追加第二个事件。续写同一楼已有手机事件时不再添加。';
export const bookHeader = (name) => '【咕叽Phone·正文｜' + name + '】';
export const bookEnd = '【/咕叽Phone】';
export const hasStoryBook = (s) => s.includes(bookHeader('手机事件总则')) && s.includes(bookEnd);
export const stripStoryBook = (s) => s.replace(/【咕叽Phone·正文｜[^】\n]+】[\s\S]*?【\/咕叽Phone】/g, '');
