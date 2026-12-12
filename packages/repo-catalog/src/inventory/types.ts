/** What a component is, as far as its files show. */
export type ComponentType =
  "infrastructure" | "library" | "service" | "tests" | "tool" | "website";

/** A file that shows why something was found. */
export interface Evidence {
  path: string;
  reason: string;
}

/** A deployable or reusable unit: a workspace package, or a folder with a Dockerfile or IaC. */
export interface FoundComponent {
  description?: string;
  /** The folder, relative to the repository root; "" for the root. */
  dir: string;
  evidence: Evidence[];
  name: string;
  type: ComponentType;
}

/** An API described by an OpenAPI or Swagger file. */
export interface FoundApi {
  /** The folder of the component that holds the file, when one does. */
  component?: string;
  description?: string;
  file: string;
  title: string;
}

/** A cloud resource declared in infrastructure code. */
export interface FoundResource {
  component?: string;
  file: string;
  name: string;
  tool: "bicep" | "cdk" | "pulumi" | "terraform";
  type: string;
}

/** The repository as a whole. */
export interface FoundSystem {
  description?: string;
  name: string;
  /** The first owner of the catch-all line in CODEOWNERS, when there is one. */
  owner?: string;
  title: string;
}

/** Everything the code shows. */
export interface Inventory {
  apis: FoundApi[];
  components: FoundComponent[];
  resources: FoundResource[];
  system: FoundSystem;
}
