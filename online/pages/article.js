// Pages with a full text per language. Copy buttons take the text of the element they name.
import { locale, speak, t } from "/text.js";
for (const a of document.querySelectorAll("[data-link]")) a.textContent = location.origin + "/#request";
speak(() => {
  document.title = t(document.body.dataset.title);
  for (const a of document.querySelectorAll("article")) a.hidden = a.lang !== locale();
  for (const b of document.querySelectorAll("[data-copy]")) b.textContent = t(b.dataset.label);
});
for (const b of document.querySelectorAll("[data-copy]"))
  b.onclick = async () => {
    const from = document.getElementById(b.dataset.copy);
    try {
      await navigator.clipboard.writeText(from.innerText.trim());
      b.textContent = t("copied");
    } catch {
      // Without the clipboard the text is selected, ready to copy by hand.
      getSelection().selectAllChildren(from);
    }
  };
