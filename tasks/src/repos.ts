/** A dependency whose source is vendored under reference-repos/. */
export interface Repo {
  readonly name: string;
  readonly url: string;
  /** The package.json dependency that decides which version to vendor. */
  readonly package: string;
  /** The git tag to fetch is this prefix followed by the pinned version. */
  readonly tagPrefix: string;
}

export const repos: ReadonlyArray<Repo> = [
  {
    name: "effect",
    url: "https://github.com/Effect-TS/effect.git",
    package: "effect",
    tagPrefix: "effect@",
  },
  {
    name: "alchemy",
    url: "https://github.com/alchemy-run/alchemy.git",
    package: "alchemy",
    tagPrefix: "v",
  },
];
