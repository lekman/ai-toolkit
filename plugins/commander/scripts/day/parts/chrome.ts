/** The styles of what frames every page: the fixed bar at the top and the footer. */
import { css } from "./css.ts";

export const chromeStyles = css`
  nav.top {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 50;
    height: 68px;
    border-bottom: 1px solid var(--line);
    background: var(--header-bg);
    backdrop-filter: saturate(140%) blur(10px);
    -webkit-backdrop-filter: saturate(140%) blur(10px);
  }
  nav.top .wrap {
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  nav.top a.home {
    display: flex;
    align-items: center;
    gap: 12px;
    text-decoration: none;
  }
  nav.top img {
    height: 28px;
    width: auto;
    filter: brightness(0) invert(1);
  }
  nav.top .name {
    font-family: var(--font-mono);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    color: var(--ink);
    white-space: nowrap;
  }
  nav.top .stamp {
    font-family: var(--font-mono);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: var(--ink-3);
  }
  footer {
    padding: 36px 0 56px;
    color: var(--ink-3);
    font-size: 13px;
    font-family: var(--font-mono);
    letter-spacing: 0.02em;
  }
`;
