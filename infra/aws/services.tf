resource "aws_lb" "web" {
  name                       = local.name
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.ingress.id]
  subnets                    = var.public_subnet_ids
  drop_invalid_header_fields = true
  desync_mitigation_mode     = "strictest"
  enable_deletion_protection = local.multi_az
}
resource "aws_lb_target_group" "web" {
  name        = local.name
  port        = 3000
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = var.vpc_id
  health_check {
    path    = "/api/health"
    matcher = "200"
  }
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.web.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = var.certificate_arn
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}
resource "aws_route53_record" "web" {
  zone_id = var.zone_id
  name    = local.hostname
  type    = "A"
  alias {
    name                   = aws_lb.web.dns_name
    zone_id                = aws_lb.web.zone_id
    evaluate_target_health = true
  }
  lifecycle {
    precondition {
      condition     = can(regex("^https://[a-zA-Z0-9.-]+/?$", var.guest_origin))
      error_message = "Supply an HTTPS origin with no path."
    }
  }
}

resource "aws_ecs_cluster" "release" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}
resource "aws_cloudwatch_log_group" "services" {
  for_each          = toset(["web", "api", "ai", "worker"])
  name              = "/tastemate/${var.environment}/${each.key}"
  retention_in_days = 14
}
data "aws_iam_policy_document" "ecs" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}
resource "aws_iam_role" "execution" {
  for_each           = toset(["app", "worker"])
  name               = "${local.name}-${each.key}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}
resource "aws_iam_role_policy_attachment" "execution" {
  for_each   = aws_iam_role.execution
  role       = each.value.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "secrets" {
  for_each = {
    app    = concat(compact(values(var.api_secret_arns)), [var.otel_traces_secret_arn])
    worker = [var.worker_database_secret_arn]
  }
  role = aws_iam_role.execution[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "secretsmanager:GetSecretValue"
      Resource = each.value
    }]
  })
}
resource "aws_iam_role" "task" {
  for_each           = toset(["app", "worker"])
  name               = "${local.name}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs.json
}
resource "aws_iam_role_policy" "data" {
  role = aws_iam_role.task["app"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.assets.arn}/*" },
      { Effect = "Allow", Action = ["sqs:SendMessage"], Resource = aws_sqs_queue.jobs.arn }
    ]
  })
}
resource "aws_iam_role_policy" "worker" {
  role = aws_iam_role.task["worker"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["sqs:ReceiveMessage", "sqs:DeleteMessage"], Resource = aws_sqs_queue.jobs.arn }
    ]
  })
}

locals {
  runtime = {
    web = {
      API_ORIGIN        = "http://127.0.0.1:3001"
      GUEST_MENU_ORIGIN = var.guest_origin
      VOICE_ENABLED     = "false"
    }
    api = {
      API_BIND_HOST            = "127.0.0.1"
      RECOMMENDATION_AI_ORIGIN = "http://127.0.0.1:3002"
      TEXT_CHAT_ENABLED        = tostring(var.enable_text)
      PILOT_BILLING_ENFORCED   = "true"
      MEDIA_S3_BUCKET          = aws_s3_bucket.assets.bucket
      WORKER_QUEUE_URL         = aws_sqs_queue.jobs.url
      VOICE_ENABLED            = "false"
    }
    ai = {
      MENU_API_ORIGIN    = "http://127.0.0.1:3001"
      TEXT_CHAT_ENABLED  = tostring(var.enable_text)
      TEXT_PROVIDER_MODE = "rules"
      VOICE_ENABLED      = "false"
    }
    worker = {
      WORKER_QUEUE_URL       = aws_sqs_queue.jobs.url
      VOICE_ALERT_EMAIL_MODE = "off"
    }
  }
  secrets = {
    web = {}
    api = { for key, arn in var.api_secret_arns : key => arn if arn != null }
    ai = {
      RECOMMENDATION_WORKLOAD_TOKEN      = var.api_secret_arns.RECOMMENDATION_WORKLOAD_TOKEN
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT = var.otel_traces_secret_arn
    }
    worker = { WORKER_DATABASE_URL = var.worker_database_secret_arn }
  }
  healthcheck = {
    web    = ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(+!r.ok)).catch(()=>process.exit(1))"]
    api    = ["CMD", "node", "-e", "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(+!r.ok)).catch(()=>process.exit(1))"]
    ai     = ["CMD", "python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:3002/health',timeout=2).close()"]
    worker = ["CMD", "python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:3003/health',timeout=2).close()"]
  }
}
resource "aws_ecs_task_definition" "release" {
  for_each                 = { app = ["api", "ai", "web"], worker = ["worker"] }
  family                   = "${local.name}-${each.key}"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = each.key == "app" ? "1024" : "512"
  memory                   = each.key == "app" ? "2048" : "1024"
  execution_role_arn       = aws_iam_role.execution[each.key].arn
  task_role_arn            = aws_iam_role.task[each.key].arn
  container_definitions = jsonencode([for app in each.value : {
    name        = app
    image       = var.images[app]
    essential   = true
    stopTimeout = app == "worker" ? 120 : 30
    environment = concat([{
      name  = "AWS_REGION"
      value = "ap-south-1"
    }], [for name, value in local.runtime[app] : { name = name, value = value }])
    secrets      = [for name, value in local.secrets[app] : { name = name, valueFrom = value }]
    portMappings = app == "web" ? [{ containerPort = 3000, protocol = "tcp" }] : []
    dependsOn    = app == "web" ? [{ containerName = "api", condition = "HEALTHY" }, { containerName = "ai", condition = "HEALTHY" }] : []
    healthCheck  = { command = local.healthcheck[app], interval = 20, timeout = 5, retries = 3, startPeriod = 25 }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-region        = "ap-south-1"
        awslogs-group         = aws_cloudwatch_log_group.services[app].name
        awslogs-stream-prefix = "ecs"
      }
    }
  }])
}
resource "aws_ecs_service" "release" {
  for_each               = aws_ecs_task_definition.release
  name                   = each.key
  cluster                = aws_ecs_cluster.release.id
  task_definition        = each.value.arn
  desired_count          = var.run_services ? (each.key == "app" ? local.replicas : 1) : 0
  launch_type            = "FARGATE"
  enable_execute_command = false

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.private_app_subnet_ids
    security_groups  = [aws_security_group.tasks.id]
    assign_public_ip = false
  }
  dynamic "load_balancer" {
    for_each = each.key == "app" ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.web.arn
      container_name   = "web"
      container_port   = 3000
    }
  }

  depends_on = [aws_lb_listener.https, aws_iam_role_policy.secrets, aws_iam_role_policy_attachment.execution]
}
