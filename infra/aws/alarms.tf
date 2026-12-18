resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  alarm_name  = "${local.name}-unhealthy-web"
  namespace   = "AWS/ApplicationELB"
  metric_name = "HealthyHostCount"
  dimensions = {
    LoadBalancer = aws_lb.web.arn_suffix
    TargetGroup  = aws_lb_target_group.web.arn_suffix
  }
  statistic           = "Minimum"
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  period              = 60
  evaluation_periods  = 2
  treat_missing_data  = "breaching"
  alarm_actions       = [var.alarm_topic_arn]
}
resource "aws_cloudwatch_metric_alarm" "http_error" {
  alarm_name  = "${local.name}-web-errors"
  namespace   = "AWS/ApplicationELB"
  metric_name = "HTTPCode_Target_5XX_Count"
  dimensions = {
    LoadBalancer = aws_lb.web.arn_suffix
    TargetGroup  = aws_lb_target_group.web.arn_suffix
  }
  statistic           = "Sum"
  threshold           = 5
  comparison_operator = "GreaterThanOrEqualToThreshold"
  period              = 60
  evaluation_periods  = 2
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}
resource "aws_cloudwatch_metric_alarm" "jobs" {
  for_each = {
    dead_letters = { queue = aws_sqs_queue.dead_letters.name, metric = "ApproximateNumberOfMessagesVisible", threshold = 1 }
    delayed_jobs = { queue = aws_sqs_queue.jobs.name, metric = "ApproximateAgeOfOldestMessage", threshold = 180 }
  }
  alarm_name          = "${local.name}-${each.key}"
  namespace           = "AWS/SQS"
  metric_name         = each.value.metric
  dimensions          = { QueueName = each.value.queue }
  statistic           = "Maximum"
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  period              = 60
  evaluation_periods  = 2
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}
output "release_endpoint" { value = var.guest_origin }
output "postgres_endpoint" { value = aws_db_instance.postgres.address }
output "guest_redis_endpoint" { value = aws_elasticache_replication_group.guest.primary_endpoint_address }
output "migration_secret_arn" { value = aws_db_instance.postgres.master_user_secret[0].secret_arn }
output "asset_bucket" { value = aws_s3_bucket.assets.bucket }
