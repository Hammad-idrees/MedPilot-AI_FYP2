FROM postgres:16-alpine

# Backups go to /backups, which must exist in the image owned by the unprivileged user: a new named volume copies its owner from here.
RUN mkdir /backups && chown postgres:postgres /backups
COPY --chmod=0755 backup-loop.sh restore.sh /usr/local/bin/
USER postgres
CMD ["backup-loop.sh"]
