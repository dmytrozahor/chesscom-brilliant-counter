// Toolbar button opens the app in its own tab. The extension never touches chess.com pages.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});
