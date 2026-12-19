#!/usr/bin/env bash
set -euo pipefail

cluster=${1:?Supply the staging or production cluster name}
app_revision=${2:?Supply the last verified app task definition ARN}
worker_revision=${3:?Supply the last verified worker task definition ARN}
case "$cluster" in
  tastemate-staging|tastemate-production) ;;
  *) echo 'Expected an explicit TasteMate release cluster.' >&2; exit 2 ;;
esac
for spec in "app:$app_revision" "worker:$worker_revision"; do
  service=${spec%%:*}
  revision=${spec#*:}
  if [[ ! "$revision" =~ ^arn:aws:ecs:ap-south-1:[0-9]{12}:task-definition/${cluster}-${service}:[0-9]+$ ]]; then
    echo 'The task definition does not match the environment and service.' >&2
    exit 2
  fi
done
for spec in "app:$app_revision" "worker:$worker_revision"; do
  service=${spec%%:*}
  revision=${spec#*:}
  aws ecs update-service --region ap-south-1 --cluster "$cluster" --service "$service" \
    --task-definition "$revision" --query 'service.taskDefinition' --output text
done
aws ecs wait services-stable --region ap-south-1 --cluster "$cluster" --services app worker
node "$(dirname "$0")/synthetic.mjs"
