FROM alpine:3.20
ARG PB_VERSION=0.40.6
RUN apk add --no-cache wget unzip ca-certificates \
 && wget -q "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip" -O /tmp/pb.zip \
 && unzip -q /tmp/pb.zip -d /usr/local/bin pocketbase \
 && chmod +x /usr/local/bin/pocketbase \
 && rm /tmp/pb.zip
COPY pb_hooks /pb_hooks
VOLUME ["/pb_data"]
EXPOSE 8090
ENTRYPOINT ["/usr/local/bin/pocketbase"]
CMD ["serve", "--http=0.0.0.0:8090", "--dir=/pb_data", "--hooksDir=/pb_hooks"]
