// Scroll the page. On wide screens the app shell scrolls only its content
// area (<main data-app-main>, Layout.jsx), so window.scrollTo would do
// nothing there; at 720px or less the document scrolls as usual.
export function scrollPage(options) {
  const main = document.querySelector("[data-app-main]");
  if (main && main.scrollHeight > main.clientHeight && getComputedStyle(main).overflowY !== "visible") {
    main.scrollTo(options);
    return;
  }
  window.scrollTo(options);
}
