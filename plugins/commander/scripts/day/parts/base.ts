/**
 * The styles every part shares: the page itself, headings, links, tables,
 * cards, lists, tags, bars and notes.
 */
import { css } from "./css.ts";

export const baseStyles = css`
  * {
    box-sizing: border-box;
  }
  html {
    -webkit-text-size-adjust: 100%;
    scroll-behavior: smooth;
  }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink-body);
    font-family: var(--font-display);
    line-height: 1.6;
    font-size: 16px;
    padding-top: 68px;
  }
  .wrap {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 clamp(20px, 5vw, 40px);
  }
  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-2);
  }
  .eyebrow::before {
    content: "";
    width: 28px;
    height: 1px;
    background: var(--accent);
  }
  h1,
  h2,
  h3 {
    font-family: var(--font-display);
    color: var(--ink);
    text-wrap: balance;
    letter-spacing: -0.02em;
  }
  h1 {
    font-size: clamp(36px, 5.2vw, 60px);
    font-weight: 600;
    line-height: 1.08;
    margin: 22px 0 20px;
  }
  h2 {
    font-size: clamp(24px, 3vw, 34px);
    font-weight: 600;
    line-height: 1.15;
    margin: 18px 0 8px;
  }
  h3 {
    font-weight: 600;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
    gap: 0;
    border: 1px solid var(--line);
  }
  .card {
    background: var(--surface-card);
    padding: 24px 26px;
    box-shadow: 0 0 0 0.5px var(--line);
  }
  section > .wrap > .card {
    border: 1px solid var(--line);
    border-top: 2px solid var(--accent);
  }
  .card h3 {
    font-size: 20px;
    margin: 0 0 12px;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    align-items: baseline;
  }
  .card h3 .n {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--accent);
  }
  ul.items {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  ul.items li {
    padding: 9px 0;
    border-top: 1px solid var(--line-soft);
    font-size: 15px;
    display: flex;
    gap: 12px;
    align-items: baseline;
  }
  ul.items li:first-child {
    border-top: 0;
  }
  .tag {
    font-family: var(--font-mono);
    font-size: 10.5px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    padding: 2px 8px;
    border: 1px solid var(--line-strong);
    color: var(--ink-2);
    white-space: nowrap;
  }
  .tag.done {
    color: var(--ok);
    border-color: rgba(76, 195, 138, 0.5);
  }
  .tag.moved {
    color: var(--warn);
    border-color: rgba(224, 164, 58, 0.5);
  }
  .tag.held {
    color: var(--bad);
    border-color: rgba(255, 107, 107, 0.5);
  }
  .bar {
    display: grid;
    grid-template-columns: 170px 1fr 48px;
    gap: 14px;
    align-items: center;
    margin: 10px 0;
    font-size: 15px;
  }
  .bar .track {
    height: 6px;
    background: var(--line);
    overflow: hidden;
  }
  .bar .fill {
    height: 100%;
    background: var(--accent);
  }
  .bar .num {
    font-family: var(--font-mono);
    text-align: right;
    color: var(--ink);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }
  th,
  td {
    text-align: left;
    padding: 10px 12px;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
  }
  th {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--ink-3);
    font-weight: 500;
  }
  td.num,
  th.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-family: var(--font-mono);
  }
  .pending {
    border: 1px dashed var(--line-strong);
    padding: 18px 20px;
    color: var(--ink-2);
    background: var(--surface-card);
  }
  .pending b {
    color: var(--ink);
  }
  .note {
    border-left: 2px solid var(--accent);
    padding: 6px 0 6px 16px;
    margin: 16px 0;
    color: var(--ink-body);
  }
  .note.warn {
    border-color: var(--warn);
  }
  .note b {
    color: var(--ink);
  }
  .muted {
    color: var(--ink-3);
  }
  .mono {
    font-family: var(--font-mono);
    font-size: 13px;
  }
  .shot {
    width: 100%;
    height: auto;
    border: 1px solid var(--line);
    display: block;
    margin-top: 12px;
  }
  a {
    color: var(--ink);
    text-decoration-color: var(--accent);
    text-underline-offset: 3px;
  }
  @media (max-width: 560px) {
    .bar {
      grid-template-columns: 100px 1fr 40px;
    }
    th,
    td {
      padding: 8px 6px;
    }
  }
  figure {
    margin: 0 0 24px;
  }
  figcaption {
    font-size: 13px;
    color: var(--ink-3);
    margin-top: 6px;
  }
  section > .wrap > .card + .card {
    margin-top: 16px;
  }
`;
