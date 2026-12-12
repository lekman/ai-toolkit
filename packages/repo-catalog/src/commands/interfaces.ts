import type { ICatalogStore } from "../catalog";
import type { IRepo } from "../inventory";

/** What a command reads and writes through. */
export interface ICommandIo {
  env: Record<string, string | undefined>;
  err(line: string): void;
  out(line: string): void;
  repo(dir: string): IRepo;
  store: ICatalogStore;
}
