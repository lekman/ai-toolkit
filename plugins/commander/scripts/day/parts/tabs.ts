/** The tab bar of a day page, and the script that shows one tab at a time. */
import { esc } from "../html.ts";

export type Tab =
  | "tasks"
  | "prs"
  | "outcome"
  | "finance"
  | "travel"
  | "prep"
  | "decide"
  | "today"
  | "standup"
  | "admin";

export interface TabDef {
  id: Tab;
  label: string;
}

/** The evening page's tabs. */
export const EVENING_TABS: readonly TabDef[] = [
  { id: "tasks", label: "Tasks" },
  { id: "prs", label: "Pull requests" },
  { id: "outcome", label: "Outcome" },
  { id: "finance", label: "Finance" },
  { id: "travel", label: "Meetings and travel" },
  { id: "prep", label: "Preparation" },
];

/** The morning page's tabs. The whole brief is preparation, so it starts on the decision. */
export const BRIEF_TABS: readonly TabDef[] = [
  { id: "decide", label: "Decide" },
  { id: "today", label: "Today" },
  { id: "prs", label: "Pull requests" },
  { id: "standup", label: "Stand-up" },
  { id: "admin", label: "Admin actions" },
];

/**
 * The bar of links, one per tab.
 * @param tabs The page's tabs, in order.
 * @returns The bar's markup.
 */
export const tabBar = (tabs: readonly TabDef[]) =>
  `<nav class="tabbar" aria-label="Sections"><div class="wrap">${tabs
    .map(
      (tab) => `<a href="#${tab.id}" data-t="${tab.id}">${esc(tab.label)}</a>`,
    )
    .join("")}</div></nav>`;

/**
 * The script that shows the tab the address names, and the first tab when it
 * names none. It goes at the end of the page's body.
 * @param tabs The page's tabs, in order.
 * @returns The script element.
 */
export const tabScript = (tabs: readonly TabDef[]) => `<script>
(function(){
  var ids=${JSON.stringify(tabs.map((tab) => tab.id))},first=${JSON.stringify(tabs[0]!.id)};
  function show(t){
    if(ids.indexOf(t)<0) t=first;
    document.querySelectorAll('section[data-tab]').forEach(function(s){s.classList.toggle('on',s.dataset.tab===t)});
    document.querySelectorAll('.tabbar a').forEach(function(a){if(a.dataset.t===t)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')});
  }
  document.querySelectorAll('.tabbar a').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();history.replaceState(null,'','#'+a.dataset.t);show(a.dataset.t);window.scrollTo({top:document.querySelector('.tabbar').offsetTop-68,behavior:'smooth'})})});
  window.addEventListener('hashchange',function(){show(location.hash.slice(1))});
  show(location.hash.slice(1));
})();
</script>`;
