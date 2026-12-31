# The image is built from the finished package (`make package`), not from source, so it contains exactly what passed the package tests.
# Building: `make image`. Running: docs/install.md.

FROM scratch AS package-amd64
ADD dist/term-code-*-linux-x64.tar.gz /

FROM scratch AS package-arm64
ADD dist/term-code-*-linux-arm64.tar.gz /

FROM package-${TARGETARCH} AS package

FROM debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
# The Git panel and the terminal use `git`, `ssh` and `less`. `tini` cleans up processes left by closed terminals.
# `upgrade` adds security fixes released after the base image was built.
RUN apt-get update \
	&& apt-get upgrade -y \
	&& apt-get install -y --no-install-recommends ca-certificates git less openssh-client tini \
	&& rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb \
	# The only writable folder. Anyone can create files in it, because `docker run --user` may name any user.
	&& install -d -m 1777 /data \
	&& useradd --uid 1000 --home-dir /data --no-create-home --shell /bin/bash term-code
COPY --from=package /term-code-*/ /opt/term-code/
# Settings, copies of unsaved files and the server's socket go to /data, so the rest can be read-only.
ENV HOME=/data TMPDIR=/data SHELL=/bin/bash LANG=C.UTF-8
VOLUME /data
WORKDIR /work
USER 1000:1000
ENTRYPOINT ["tini", "-s", "--", "/opt/term-code/bin/term-code"]
