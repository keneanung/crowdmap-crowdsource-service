# Changelog

## [1.5.0](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.4.1...v1.5.0) (2026-12-23)


### Features

* cache changelogs that finish after the response deadline ([#377](https://github.com/keneanung/crowdmap-crowdsource-service/issues/377)) ([fd14683](https://github.com/keneanung/crowdmap-crowdsource-service/commit/fd146839272731e40a295da9f0851390ece99341))
* support compatible changelog APIs and editorial input ([#354](https://github.com/keneanung/crowdmap-crowdsource-service/issues/354)) ([8a7424a](https://github.com/keneanung/crowdmap-crowdsource-service/commit/8a7424a178c396b1deb2cdf73ecf102c743ca12f))


### Bug Fixes

* keep map review responsive when selecting reports ([#376](https://github.com/keneanung/crowdmap-crowdsource-service/issues/376)) ([d2c3d48](https://github.com/keneanung/crowdmap-crowdsource-service/commit/d2c3d48e3358c55ddb26f4a8fc2dd277d9188a87))
* send large map selections in request bodies ([#378](https://github.com/keneanung/crowdmap-crowdsource-service/issues/378)) ([cc1645f](https://github.com/keneanung/crowdmap-crowdsource-service/commit/cc1645fc8df67f28e2d7a056b5c3428caf8da85c))

## [1.4.1](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.4.0...v1.4.1) (2026-10-19)


### Bug Fixes

* clean up orphaned changes and fence observation writes ([#347](https://github.com/keneanung/crowdmap-crowdsource-service/issues/347)) ([b1260c6](https://github.com/keneanung/crowdmap-crowdsource-service/commit/b1260c6221017f645bc12e65aa72583220ca1547))
* **deps:** bump uuid from 14.0.2 to 14.0.3 ([#348](https://github.com/keneanung/crowdmap-crowdsource-service/issues/348)) ([a6e9a6c](https://github.com/keneanung/crowdmap-crowdsource-service/commit/a6e9a6c1a9e12c040a7a8565d11fac2bd4a37492))


### Other

* **deps-dev:** bump @typescript-eslint/eslint-plugin from 8.71.1 to 8.71.2 ([#351](https://github.com/keneanung/crowdmap-crowdsource-service/issues/351)) ([59d4e98](https://github.com/keneanung/crowdmap-crowdsource-service/commit/59d4e981a3652deb78c3c9cb0bc49bf9c45b5118))
* **deps-dev:** bump @typescript-eslint/parser from 8.71.1 to 8.71.2 ([#350](https://github.com/keneanung/crowdmap-crowdsource-service/issues/350)) ([6dea013](https://github.com/keneanung/crowdmap-crowdsource-service/commit/6dea01307d6732ba01da08aab86db13255519221))
* **deps-dev:** bump prettier from 3.9.9 to 3.9.10 ([#349](https://github.com/keneanung/crowdmap-crowdsource-service/issues/349)) ([e2189f5](https://github.com/keneanung/crowdmap-crowdsource-service/commit/e2189f5c91764b6c3399312ede81d6be7fa3a844))
* **deps-dev:** bump ts-jest from 29.4.14 to 29.4.15 ([#352](https://github.com/keneanung/crowdmap-crowdsource-service/issues/352)) ([cb5fa8e](https://github.com/keneanung/crowdmap-crowdsource-service/commit/cb5fa8ee1b025afca013418030d4696f2a930b76))

## [1.4.0](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.3.1...v1.4.0) (2026-10-16)


### Features

* **changelog:** generate configurable prose from typed map changes ([#344](https://github.com/keneanung/crowdmap-crowdsource-service/issues/344)) ([04743b9](https://github.com/keneanung/crowdmap-crowdsource-service/commit/04743b9b01894c70863e432d78e4523b77102596))
* **map:** cache equivalent generated map outputs ([#340](https://github.com/keneanung/crowdmap-crowdsource-service/issues/340)) ([29ca9fb](https://github.com/keneanung/crowdmap-crowdsource-service/commit/29ca9fb7da2e15d0a01874e8d74bc0ae3181f12b))
* **map:** generate cached AI-assisted changelogs ([#341](https://github.com/keneanung/crowdmap-crowdsource-service/issues/341)) ([83f4311](https://github.com/keneanung/crowdmap-crowdsource-service/commit/83f4311301746d49fcb35ba6333bcaba921c9331))
* replace stale map support with current observations ([#328](https://github.com/keneanung/crowdmap-crowdsource-service/issues/328)) ([85f92a1](https://github.com/keneanung/crowdmap-crowdsource-service/commit/85f92a11727f2d91aab27ab65fea307e11691fe4))
* **review:** group reports by area and room ([#331](https://github.com/keneanung/crowdmap-crowdsource-service/issues/331)) ([5ae8fd5](https://github.com/keneanung/crowdmap-crowdsource-service/commit/5ae8fd5ab066fc3ef00b9f4cb553c74a91102ccc))


### Bug Fixes

* **changelog:** configure the provider request timeout ([#343](https://github.com/keneanung/crowdmap-crowdsource-service/issues/343)) ([fec0b43](https://github.com/keneanung/crowdmap-crowdsource-service/commit/fec0b434c81e113007314f63cb7394c344642ae2))
* **changelog:** consolidate exit removal cleanup ([#342](https://github.com/keneanung/crowdmap-crowdsource-service/issues/342)) ([ae0c2cf](https://github.com/keneanung/crowdmap-crowdsource-service/commit/ae0c2cf864ea79f51b370ab1d7c61d5ef0c9e2b9))
* **changelog:** preserve source lines in Lua entries ([#346](https://github.com/keneanung/crowdmap-crowdsource-service/issues/346)) ([7e684b5](https://github.com/keneanung/crowdmap-crowdsource-service/commit/7e684b5849df8819929ff4b622fe339f4380edcb))
* **changelog:** use the opening sentence as the Lua title ([#345](https://github.com/keneanung/crowdmap-crowdsource-service/issues/345)) ([acbba76](https://github.com/keneanung/crowdmap-crowdsource-service/commit/acbba76d686a618157e1329e016f5b4c1f7fa84f))
* **deps:** bump express-rate-limit from 8.7.0 to 8.7.1 ([#333](https://github.com/keneanung/crowdmap-crowdsource-service/issues/333)) ([31943d8](https://github.com/keneanung/crowdmap-crowdsource-service/commit/31943d8c70027b30a07f45818103b3ed2ae4ea23))
* **deps:** bump the npm_and_yarn group across 1 directory with 2 updates ([#330](https://github.com/keneanung/crowdmap-crowdsource-service/issues/330)) ([ccd1edf](https://github.com/keneanung/crowdmap-crowdsource-service/commit/ccd1edf6c1c3f3918347253578f02591ece4a1b1))


### Other

* **deps-dev:** bump @types/node from 26.6.4 to 26.6.5 ([#334](https://github.com/keneanung/crowdmap-crowdsource-service/issues/334)) ([6039639](https://github.com/keneanung/crowdmap-crowdsource-service/commit/60396399e9e2817b7af1e6abc8f94eaa2cdb21e6))
* **deps-dev:** bump @typescript-eslint/eslint-plugin from 8.71.0 to 8.71.1 ([#336](https://github.com/keneanung/crowdmap-crowdsource-service/issues/336)) ([9f5a539](https://github.com/keneanung/crowdmap-crowdsource-service/commit/9f5a53904b23c644f3968b4c744042a46eae7b2b))
* **deps-dev:** bump eslint from 10.11.0 to 10.12.0 ([#338](https://github.com/keneanung/crowdmap-crowdsource-service/issues/338)) ([147f323](https://github.com/keneanung/crowdmap-crowdsource-service/commit/147f32320b65778b609918962a32da3919c34896))
* **deps-dev:** bump supertest from 7.3.0 to 7.3.1 ([#332](https://github.com/keneanung/crowdmap-crowdsource-service/issues/332)) ([931bc4a](https://github.com/keneanung/crowdmap-crowdsource-service/commit/931bc4a8051f4033101445d56679b57aa8b9b5aa))
* **deps:** bump actions/setup-node from 7.0.0 to 7.1.0 ([#339](https://github.com/keneanung/crowdmap-crowdsource-service/issues/339)) ([d6b28e9](https://github.com/keneanung/crowdmap-crowdsource-service/commit/d6b28e93c5e229c6874414d2bee41abed1beb5cd))

## [1.3.1](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.3.0...v1.3.1) (2026-10-06)


### Bug Fixes

* update proxy-addr to resolve release audit failure ([#326](https://github.com/keneanung/crowdmap-crowdsource-service/issues/326)) ([4a1b05d](https://github.com/keneanung/crowdmap-crowdsource-service/commit/4a1b05dbbaf365c3b8b68e81945ae34a45c08bfb))

## [1.3.0](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.2.3...v1.3.0) (2026-10-05)


### Features

* preview all pending reports and focus rooms without reloading maps ([#325](https://github.com/keneanung/crowdmap-crowdsource-service/issues/325)) ([ed879dd](https://github.com/keneanung/crowdmap-crowdsource-service/commit/ed879ddf84c1d8c14ed7e2950cb3ecd7e3a1409c))


### Bug Fixes

* **deps:** bump mongodb from 7.6.0 to 7.7.0 ([#319](https://github.com/keneanung/crowdmap-crowdsource-service/issues/319)) ([fd05bcf](https://github.com/keneanung/crowdmap-crowdsource-service/commit/fd05bcfef3e44b7ee6d343d6b3a5a41061009a98))
* review rooms missing from the baseline map ([#323](https://github.com/keneanung/crowdmap-crowdsource-service/issues/323)) ([45ac9ee](https://github.com/keneanung/crowdmap-crowdsource-service/commit/45ac9ee927066600c9875955f62cc4cf36a8f640))


### Other

* **deps-dev:** bump @types/node from 26.6.2 to 26.6.4 ([#320](https://github.com/keneanung/crowdmap-crowdsource-service/issues/320)) ([c9c818b](https://github.com/keneanung/crowdmap-crowdsource-service/commit/c9c818b457509a36885e4819a79124591ea55c82))
* **deps-dev:** bump @typescript-eslint/eslint-plugin from 8.70.1 to 8.71.0 ([#318](https://github.com/keneanung/crowdmap-crowdsource-service/issues/318)) ([67b7dd4](https://github.com/keneanung/crowdmap-crowdsource-service/commit/67b7dd4b9cca4c903140507044993ca659297e2d))
* **deps-dev:** bump @typescript-eslint/parser from 8.70.1 to 8.71.0 ([#317](https://github.com/keneanung/crowdmap-crowdsource-service/issues/317)) ([34fb693](https://github.com/keneanung/crowdmap-crowdsource-service/commit/34fb69346a0eb404247c70e524d710b057103413))
* **deps-dev:** bump brace-expansion from 1.1.18 to 1.1.21 in the npm_and_yarn group across 1 directory ([#322](https://github.com/keneanung/crowdmap-crowdsource-service/issues/322)) ([dfdfc21](https://github.com/keneanung/crowdmap-crowdsource-service/commit/dfdfc21693e3bd8c7646cf1712e719ffeb5c5114))
* **deps-dev:** bump ts-jest from 29.4.13 to 29.4.14 ([#321](https://github.com/keneanung/crowdmap-crowdsource-service/issues/321)) ([a92bfef](https://github.com/keneanung/crowdmap-crowdsource-service/commit/a92bfefae68920fff343eb05eddd68102b6556cf))

## [1.2.3](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.2.2...v1.2.3) (2026-09-29)


### Bug Fixes

* **deps:** bump ip-address from 10.3.1 to 10.7.2 in the npm_and_yarn group across 1 directory ([#314](https://github.com/keneanung/crowdmap-crowdsource-service/issues/314)) ([559145c](https://github.com/keneanung/crowdmap-crowdsource-service/commit/559145c04f72e68e0e4b625d2c840bfdd93d0274))
* **deps:** bump mudlet-map-renderer from 3.1.1 to 3.2.0 ([#312](https://github.com/keneanung/crowdmap-crowdsource-service/issues/312)) ([b468380](https://github.com/keneanung/crowdmap-crowdsource-service/commit/b468380058688a98b9bc293a9102abbe59ecf87e))
* **explorer:** show modals above navigation ([#308](https://github.com/keneanung/crowdmap-crowdsource-service/issues/308)) ([7fa53c1](https://github.com/keneanung/crowdmap-crowdsource-service/commit/7fa53c1346fff45e670066ce07995ba876e3684e))


### Documentation

* describe live IRE Mapping Script setup ([#315](https://github.com/keneanung/crowdmap-crowdsource-service/issues/315)) ([7174602](https://github.com/keneanung/crowdmap-crowdsource-service/commit/7174602fc5c184e210ed19937ad365550c13ea87))


### Other

* **deps-dev:** bump prettier from 3.9.8 to 3.9.9 ([#313](https://github.com/keneanung/crowdmap-crowdsource-service/issues/313)) ([f7d6f83](https://github.com/keneanung/crowdmap-crowdsource-service/commit/f7d6f83361aa763bc378b5e0323940b302e7072f))
* **deps-dev:** bump ts-jest from 29.4.12 to 29.4.13 ([#311](https://github.com/keneanung/crowdmap-crowdsource-service/issues/311)) ([f1d4cd0](https://github.com/keneanung/crowdmap-crowdsource-service/commit/f1d4cd035496e03b494cca2bcf21eb90fb3dbbfc))
* include documentation in release notes ([#316](https://github.com/keneanung/crowdmap-crowdsource-service/issues/316)) ([b92fada](https://github.com/keneanung/crowdmap-crowdsource-service/commit/b92fada539d1157df1f92b5bdc303a10c83070ae))
* skip auto-merge for ineligible Dependabot updates ([#307](https://github.com/keneanung/crowdmap-crowdsource-service/issues/307)) ([3db94a0](https://github.com/keneanung/crowdmap-crowdsource-service/commit/3db94a05ec53c59c762369034b2339fddd09f97d))

## [1.2.2](https://github.com/keneanung/crowdmap-crowdsource-service/compare/v1.2.1...v1.2.2) (2026-09-27)


### Bug Fixes

* **explorer:** keep the toolbar below the site navigation ([687c23f](https://github.com/keneanung/crowdmap-crowdsource-service/commit/687c23f9f1a0b278045df7d2518e06fea696b974))
* **map:** include a reporter's pending changes in map downloads ([61bce76](https://github.com/keneanung/crowdmap-crowdsource-service/commit/61bce766e3c79ddf80ff5042b52743140c9fd4c1))
* **ci:** address automation review findings ([4789e8f](https://github.com/keneanung/crowdmap-crowdsource-service/commit/4789e8fc669197c59b2af00cc973801aa5b3ae19))
* **ci:** harden image publication workflows ([237406c](https://github.com/keneanung/crowdmap-crowdsource-service/commit/237406cacd098d74ba65b901417c3950d2efcb6d))
* **ci:** isolate release image retries ([313bfb5](https://github.com/keneanung/crowdmap-crowdsource-service/commit/313bfb576f4510b16a794f648c01cb457804932f))
* **ci:** keep rolling image tags current ([0a5d32d](https://github.com/keneanung/crowdmap-crowdsource-service/commit/0a5d32db83d8fe0bdeac6d7f7a1b9859e51da037))
* **ci:** reconcile the rolling release image ([7fd6e23](https://github.com/keneanung/crowdmap-crowdsource-service/commit/7fd6e230c18e696b838d5922c7ffbfe2f20f0ba5))
* **ci:** restore latest on newest release retry ([c8d88f9](https://github.com/keneanung/crowdmap-crowdsource-service/commit/c8d88f914dff86942a2794d1a167baf1cdbfb397))
* **ci:** serialize release image publication ([dffe037](https://github.com/keneanung/crowdmap-crowdsource-service/commit/dffe037225185be5231e8a90cf0a16b6b03dc5b9))
* **deps:** bump mudlet-map-renderer from 3.1.0 to 3.1.1 ([#305](https://github.com/keneanung/crowdmap-crowdsource-service/issues/305)) ([1876ed5](https://github.com/keneanung/crowdmap-crowdsource-service/commit/1876ed5e7037e37eb9896117eabb485883982e5d))
