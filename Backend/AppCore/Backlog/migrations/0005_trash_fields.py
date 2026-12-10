from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("backlog", "0004_task_reporter"),
    ]

    operations = [
        migrations.AddField(
            model_name="task",
            name="deleted_at",
            field=models.DateTimeField(blank=True, db_index=True, null=True),
        ),
        migrations.AlterModelOptions(
            name="task",
            options={
                "base_manager_name": "all_objects",
                "default_manager_name": "objects",
                "ordering": ["order", "id"],
            },
        ),
    ]
