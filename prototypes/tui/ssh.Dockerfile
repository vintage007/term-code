# Only for measurements: the SSH server and tmux in which the prototypes run.
FROM debian:12-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssh-server tmux procps iproute2 locales-all && rm -rf /var/lib/apt/lists/* \
	&& mkdir -p /run/sshd && useradd -m -s /bin/bash tester && install -d -o tester -g tester -m 700 /home/tester/.ssh
COPY --chown=tester:tester key.pub /home/tester/.ssh/authorized_keys
COPY node /opt/node
COPY node_modules /app/node_modules
COPY out /app/out
CMD ["/usr/sbin/sshd", "-D", "-e", "-o", "PasswordAuthentication=no", "-o", "PermitRootLogin=no", "-o", "AllowUsers=tester"]
