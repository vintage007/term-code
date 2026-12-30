# Obraz powstaje z gotowej paczki (`make package`), a nie ze źródeł, więc zawiera dokładnie to, co przeszło jej testy.
# Budowa: `make image`. Uruchamianie: docs/install.md.

FROM scratch AS package-amd64
ADD dist/term-code-*-linux-x64.tar.gz /

FROM scratch AS package-arm64
ADD dist/term-code-*-linux-arm64.tar.gz /

FROM package-${TARGETARCH} AS package

FROM debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
# `git`, `ssh` i `less` to programy, z których korzysta panel Gita i terminal. `tini` sprząta procesy po zamkniętych terminalach.
# `upgrade` dokłada poprawki bezpieczeństwa wydane po powstaniu obrazu bazowego.
RUN apt-get update \
	&& apt-get upgrade -y \
	&& apt-get install -y --no-install-recommends ca-certificates git less openssh-client tini \
	&& rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb \
	# Jedyny katalog z prawem zapisu. Każdy może w nim tworzyć pliki, bo `docker run --user` podaje dowolnego użytkownika.
	&& install -d -m 1777 /data \
	&& useradd --uid 1000 --home-dir /data --no-create-home --shell /bin/bash term-code
COPY --from=package /term-code-*/ /opt/term-code/
# Ustawienia, kopie niezapisanych plików i gniazdo serwera trafiają do /data, więc reszta może być tylko do odczytu.
ENV HOME=/data TMPDIR=/data SHELL=/bin/bash LANG=C.UTF-8
VOLUME /data
WORKDIR /work
USER 1000:1000
ENTRYPOINT ["tini", "-s", "--", "/opt/term-code/bin/term-code"]
