# Database backups for WatchTogether: pg_dump (same major version as the database)
# + rclone for the encrypted off-server copy.
FROM postgres:17-alpine
# (empty rclone.conf: every rclone setting comes from environment variables)
RUN apk add --no-cache rclone tzdata \
 && mkdir -p /root/.config/rclone \
 && touch /root/.config/rclone/rclone.conf
COPY backup.sh /usr/local/bin/wt-backup
RUN chmod 0755 /usr/local/bin/wt-backup
ENTRYPOINT ["/usr/local/bin/wt-backup"]
CMD ["loop"]
