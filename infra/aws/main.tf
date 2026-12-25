terraform {
  required_version = "~> 1.13.0"
  backend "s3" {}
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "ap-south-1"
  default_tags {
    tags = { Application = "TasteMate", Environment = var.environment }
  }
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Use an isolated staging or production environment."
  }
}
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = set(string) }
variable "private_app_subnet_ids" { type = set(string) }
variable "private_data_subnet_ids" { type = set(string) }
variable "certificate_arn" { type = string }
variable "guest_origin" { type = string }
variable "zone_id" { type = string }
variable "alarm_topic_arn" { type = string }
variable "redis_user_group_id" { type = string }
variable "otel_traces_secret_arn" {
  description = "Secret containing the private OTLP/HTTP traces endpoint."
  type        = string
}
variable "api_secret_arns" {
  type = object({
    DATABASE_RUNTIME_URL          = string
    DATABASE_PLATFORM_URL         = optional(string)
    GUEST_REDIS_URL               = string
    RECOMMENDATION_WORKLOAD_TOKEN = string
  })
}
variable "worker_database_secret_arn" { type = string }
variable "images" {
  type = object({ web = string, api = string, ai = string, worker = string })
  validation {
    condition     = alltrue([for image in values(var.images) : can(regex("^[0-9]{12}\\.dkr\\.ecr\\.ap-south-1\\.amazonaws\\.com/.+@sha256:[0-9a-f]{64}$", image))])
    error_message = "Use immutable image digests from Mumbai ECR."
  }
}
variable "run_services" {
  description = "Enable ECS services after database migrations and release prerequisites."
  type        = bool
  default     = false
}
variable "enable_text" {
  type    = bool
  default = false
}

data "aws_caller_identity" "current" {}

locals {
  name     = "tastemate-${var.environment}"
  hostname = trimprefix(trimsuffix(var.guest_origin, "/"), "https://")
  replicas = var.environment == "production" ? 2 : 1
  multi_az = var.environment == "production"
}

resource "aws_security_group" "ingress" {
  name   = "${local.name}-ingress"
  vpc_id = var.vpc_id
}
resource "aws_security_group" "tasks" {
  name   = "${local.name}-tasks"
  vpc_id = var.vpc_id
}
resource "aws_security_group" "data" {
  name   = "${local.name}-data"
  vpc_id = var.vpc_id
}
resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.ingress.id
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "proxy" {
  security_group_id            = aws_security_group.ingress.id
  referenced_security_group_id = aws_security_group.tasks.id
  from_port                    = 3000
  to_port                      = 3000
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "web" {
  security_group_id            = aws_security_group.tasks.id
  referenced_security_group_id = aws_security_group.ingress.id
  from_port                    = 3000
  to_port                      = 3000
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "data" {
  for_each                     = toset(["5432", "6379"])
  security_group_id            = aws_security_group.data.id
  referenced_security_group_id = aws_security_group.tasks.id
  from_port                    = tonumber(each.key)
  to_port                      = tonumber(each.key)
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "data" {
  for_each                     = toset(["5432", "6379"])
  security_group_id            = aws_security_group.tasks.id
  referenced_security_group_id = aws_security_group.data.id
  from_port                    = tonumber(each.key)
  to_port                      = tonumber(each.key)
  ip_protocol                  = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "cloud_https" {
  security_group_id = aws_security_group.tasks.id
  cidr_ipv4         = "0.0.0.0/0"
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_db_subnet_group" "data" {
  name       = local.name
  subnet_ids = var.private_data_subnet_ids
}
resource "aws_db_parameter_group" "postgres" {
  name   = local.name
  family = "postgres16"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}
resource "aws_db_instance" "postgres" {
  identifier                  = local.name
  db_name                     = "tastemate"
  engine                      = "postgres"
  engine_version              = "16"
  instance_class              = "db.t4g.medium"
  allocated_storage           = 30
  max_allocated_storage       = 150
  username                    = "tastemate_migration"
  manage_master_user_password = true
  storage_encrypted           = true
  multi_az                    = local.multi_az
  publicly_accessible         = false
  vpc_security_group_ids      = [aws_security_group.data.id]
  db_subnet_group_name        = aws_db_subnet_group.data.name
  parameter_group_name        = aws_db_parameter_group.postgres.name
  backup_retention_period     = 14
  copy_tags_to_snapshot       = true
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = "${local.name}-final"
}
resource "aws_elasticache_subnet_group" "data" {
  name       = local.name
  subnet_ids = var.private_data_subnet_ids
}
resource "aws_elasticache_replication_group" "guest" {
  replication_group_id       = local.name
  description                = "Short-lived guest sessions and voice admission"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = "cache.t4g.small"
  num_cache_clusters         = local.replicas
  automatic_failover_enabled = local.multi_az
  multi_az_enabled           = local.multi_az
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  transit_encryption_mode    = "required"
  subnet_group_name          = aws_elasticache_subnet_group.data.name
  security_group_ids         = [aws_security_group.data.id]
  user_group_ids             = [var.redis_user_group_id]
  snapshot_retention_limit   = 0
}
resource "aws_s3_bucket" "assets" {
  bucket = "${local.name}-assets-${data.aws_caller_identity.current.account_id}"
}
resource "aws_s3_bucket_public_access_block" "assets" {
  bucket                  = aws_s3_bucket.assets.id
  block_public_acls       = true
  block_public_policy     = true
  restrict_public_buckets = true
  ignore_public_acls      = true
}
resource "aws_s3_bucket_versioning" "assets" {
  bucket = aws_s3_bucket.assets.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "assets" {
  bucket = aws_s3_bucket.assets.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}
resource "aws_sqs_queue" "dead_letters" {
  name                      = "${local.name}-jobs-dead"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
}
resource "aws_sqs_queue" "jobs" {
  name                       = "${local.name}-jobs"
  visibility_timeout_seconds = 120
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dead_letters.arn
    maxReceiveCount     = 5
  })
}

resource "aws_s3_bucket_policy" "secure_assets" {
  bucket = aws_s3_bucket.assets.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "RequireTLS"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.assets.arn, "${aws_s3_bucket.assets.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
}
resource "aws_sqs_queue_redrive_allow_policy" "dead_letters" {
  queue_url = aws_sqs_queue.dead_letters.url
  redrive_allow_policy = jsonencode({
    redrivePermission = "byQueue"
    sourceQueueArns   = [aws_sqs_queue.jobs.arn]
  })
}
