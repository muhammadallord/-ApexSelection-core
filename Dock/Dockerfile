FROM nginx:1.27-alpine

COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY web/ /usr/share/nginx/html/
COPY web/ /usr/share/nginx/html/web/

EXPOSE 10000
