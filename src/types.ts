/**
 * The Standard Schema v1 interface.
 * @see https://github.com/standard-schema/standard-schema
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": StandardSchemaV1.Props<Input, Output>;
}

export declare namespace StandardSchemaV1 {
  export interface Props<Input = unknown, Output = Input> {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => Result<Output> | Promise<Result<Output>>;
    readonly types?: Types<Input, Output> | undefined;
  }

  export type Result<Output> = SuccessResult<Output> | FailureResult;

  export interface SuccessResult<Output> {
    readonly value: Output;
    readonly issues?: undefined;
  }

  export interface FailureResult {
    readonly issues: ReadonlyArray<Issue>;
  }

  export interface Issue {
    readonly message: string;
    readonly path?: ReadonlyArray<PropertyKey | PathSegment> | undefined;
  }

  export interface PathSegment {
    readonly key: PropertyKey;
  }

  export interface Types<Input = unknown, Output = Input> {
    readonly input: Input;
    readonly output: Output;
  }
}

/** A validated environment: the schema's output, keyed by variable name. */
export type ValidatedEnv = Record<string, unknown>;

/** Raw environment input, as found on `process.env`. */
export type RawEnv = Record<string, string | undefined>;

/** Options shared by every bundler integration. */
export interface EnvaultOptions {
  /** A Standard Schema object. Mutually exclusive with `schemaFile`. */
  schema?: StandardSchemaV1;
  /**
   * Path (relative to the project root) to a module that default-exports a
   * Standard Schema. Mutually exclusive with `schema`.
   */
  schemaFile?: string;
  /** The virtual module specifier to import from. Defaults to `"virtual:env"`. */
  virtualModule?: string;
  /** Where to write the generated `.d.ts`. Defaults to `"./env.d.ts"`. */
  dtsFile?: string;
  /**
   * Name prefixes of variables that may be inlined into the bundle. Defaults to
   * `["VITE_", "EXPO_PUBLIC_", "PUBLIC_"]`. A validated variable without one of
   * these prefixes (and not in `clientAllowlist`) fails the build.
   */
  publicPrefix?: string | string[];
  /** Exact variable names that may be inlined into the bundle whatever their prefix. */
  clientAllowlist?: string[];
  /**
   * Inline every validated variable, whatever its name. Only for bundles that
   * never reach a browser or device (a server build): anything inlined into
   * client code is readable by anyone who has the app.
   */
  unsafeExposeAll?: boolean;
}

/** Options for the Metro integration. */
export type MetroEnvOptions = EnvaultOptions;

export interface MetroResolution {
  readonly type: string;
  readonly filePath?: string;
  readonly [key: string]: unknown;
}

export interface MetroResolutionContext {
  readonly originModulePath: string;
  readonly resolveRequest: (
    context: MetroResolutionContext,
    moduleName: string,
    platform: string | null,
  ) => MetroResolution;
  readonly [key: string]: unknown;
}

export interface MetroConfig {
  projectRoot?: string;
  watchFolders?: string[];
  resolver?: {
    resolveRequest?: (
      context: MetroResolutionContext,
      moduleName: string,
      platform: string | null,
    ) => MetroResolution;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type WithEnvConfig = <T extends MetroConfig>(
  config: T,
  options: MetroEnvOptions,
) => T;
