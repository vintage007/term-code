# The tester added to a finished term-code image. The program inside is untouched: it is exactly what users get.
# Used by compose.yaml next to it; how to run it: docs/soak-test.md.
ARG TERM_CODE_IMAGE

# The same Node version as in scripts/node.txt. It only bundles the tester; the tester runs in the Node of the program.
FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS build
WORKDIR /repo
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts/build-soak.mjs scripts/
COPY test/gitRepository.ts test/
COPY test/e2e/harness.ts test/e2e/
COPY test/soak/ test/soak/
RUN node scripts/build-soak.mjs /soak/main.mjs

# hadolint ignore=DL3006
FROM ${TERM_CODE_IMAGE}
COPY --from=build /soak/ /opt/soak/
USER 0
# `node-pty` has a native part that fits this image, so the tester uses the copy from the program.
RUN ln -s /opt/term-code/lib/node_modules /opt/soak/node_modules \
	&& install -d -m 1777 /logs /work
USER 1000:1000
ENV TERM_CODE_PROGRAM=/opt/term-code/bin/term-code SOAK_LOGS=/logs SOAK_WORK=/work
ENTRYPOINT ["tini", "-s", "--", "/opt/term-code/lib/node", "/opt/soak/main.mjs"]
