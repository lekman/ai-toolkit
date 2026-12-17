/**
 * The filter of the morning brief: a client menu and a "Hide done" box beside
 * the heading of each list of work it filters. Every copy on the page shows
 * the same choice. The address keeps it, as "?client=acme&hide=done", and the
 * browser remembers it for the next brief.
 */
import type { BriefData } from "../io.ts";

import { esc } from "../html.ts";
import { asksOf, clientName } from "./brief-data.ts";
import { css } from "./css.ts";

/**
 * The controls. They list each client with an ask or a task in the brief, so
 * every copy on the page has the same choices.
 * @param brief The brief.
 * @returns The controls' markup.
 */
export function filterTools(brief: BriefData): string {
  const ids = new Set([
    ...asksOf(brief).flatMap((ask) => ask.clientIds),
    ...brief.planned.map((task) => task.clientId),
  ]);
  const options = [...ids]
    .map((id) => ({ id, name: clientName(brief, id) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name }) => `<option value="${esc(id)}">${esc(name)}</option>`)
    .join("");
  return `<div class="tools"><span class="shown" role="status"></span><select name="client" aria-label="Client" autocomplete="off"><option value="">All clients</option>${options}</select><label><input type="checkbox" name="hide" autocomplete="off">Hide done</label></div>`;
}

/**
 * The attribute that tells the filter whose row it is.
 * @param ids The ids of the row's clients.
 * @returns The attribute, with a space before it.
 */
export const rowClients = (ids: readonly string[]) =>
  ` data-clients="${esc(JSON.stringify(ids))}"`;

/**
 * The script that filters the lists. It goes at the end of the page's body.
 *
 * A choice in the address wins over the remembered one and is then remembered
 * in its place. "?client=" with no value asks for every client. A chosen
 * client with no row in this brief shows every client and stays the choice.
 */
export const filterScript = `<script>
(function(){
  var all=function(q,from){return Array.prototype.slice.call((from||document).querySelectorAll(q))};
  var menus=all('.tools select'),boxes=all('.tools input'),key='commander.brief.filter',last={};
  try{last=JSON.parse(localStorage.getItem(key))||{}}catch(e){}
  var asked=new URLSearchParams(location.search);
  var client=asked.has('client')?asked.get('client'):String(last.client||'');
  var hide=asked.has('hide')?asked.get('hide')==='done':last.hide===true;
  function show(){
    var known=all('option',menus[0]).some(function(o){return o.value===client}),one=known?client:'';
    menus.forEach(function(m){m.value=one});
    boxes.forEach(function(b){b.checked=hide});
    all('.tools').forEach(function(tools){
      var rows=all('[data-clients]',tools.closest('section'));
      rows.forEach(function(r){r.hidden=(one!==''&&JSON.parse(r.dataset.clients).indexOf(one)<0)||(hide&&r.classList.contains('decided'))});
      var shown=rows.filter(function(r){return !r.hidden}).length;
      tools.querySelector('.shown').textContent=(known?'':'The chosen client has nothing here. ')+(shown<rows.length?shown+' of '+rows.length+' shown':'');
    });
    var url=new URL(location.href);
    if(client) url.searchParams.set('client',client); else url.searchParams.delete('client');
    if(hide) url.searchParams.set('hide','done'); else url.searchParams.delete('hide');
    if(url.href!==location.href) history.replaceState(null,'',url);
    try{localStorage.setItem(key,JSON.stringify({client:client,hide:hide}))}catch(e){}
  }
  menus.forEach(function(m){m.addEventListener('change',function(){client=m.value;show()})});
  boxes.forEach(function(b){b.addEventListener('change',function(){hide=b.checked;show()})});
  show();
})();
</script>`;

/** The controls, at the right of a section's heading. They need the script, so they show only with it. */
export const filterStyles = css`
  .headline {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 0 24px;
    margin-bottom: 14px;
  }
  .headline + .lede {
    margin-top: -8px;
  }
  /* A list row is a flex box, which would show it in spite of "hidden". */
  [data-clients][hidden] {
    display: none;
  }
  .tools {
    display: none;
  }
  .js .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
    margin: 8px 0;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--ink-2);
  }
  .tools .shown {
    color: var(--ink-3);
  }
  .tools select {
    font: inherit;
    color: var(--ink);
    background: var(--surface-card);
    border: 1px solid var(--line-strong);
    border-radius: 0;
    padding: 7px 10px;
  }
  .tools label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .tools input {
    accent-color: var(--accent);
    margin: 0;
  }
  .tools select:focus-visible,
  .tools input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
`;
