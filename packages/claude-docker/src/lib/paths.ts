/**
 * Paths and the user inside the container.
 *
 * Kept apart from the image definition so that the engine command builders can
 * use them without importing the image module, which imports them in turn.
 */

/** The user inside the container. Never root — see the Dockerfile comment. */
export const CONTAINER_USER = "claude";
export const CONTAINER_UID = 1001;
export const CONTAINER_HOME = `/home/${CONTAINER_USER}`;
/** Where the repo is cloned, inside the container. */
export const WORKDIR = "/work";
/**
 * Claude Code's managed settings location on Linux.
 *
 * Managed settings sit at the top of the precedence list and cannot be
 * overridden by user, project, or local settings — which is the whole point
 * here, because the checkout at ${WORKDIR} is writable by design.
 */
export const MANAGED_DIR = "/etc/claude-code";
export const MANAGED_SETTINGS = `${MANAGED_DIR}/managed-settings.json`;
/** Where a mounted Obsidian vault appears inside the container. */
export const CONTAINER_VAULT = `${CONTAINER_HOME}/vault`;
