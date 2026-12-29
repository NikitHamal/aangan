from django.db import models


class Layer(models.Model):
    """A language that someone added to a book, as the file their app sent. It is shared once a teacher accepts it."""
    class State(models.TextChoices):
        WAITING = "waiting", "Waiting"
        SHARED = "shared", "Shared"
        DECLINED = "declined", "Declined"

    key = models.SlugField(primary_key=True, max_length=40)
    book = models.SlugField(max_length=40)
    title = models.CharField(max_length=200)
    lang = models.CharField(max_length=40)
    by = models.CharField(max_length=60)
    pages = models.PositiveIntegerField()
    recorded = models.PositiveIntegerField()
    checked = models.PositiveIntegerField()
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)
    state = models.CharField(max_length=10, choices=State.choices, default=State.WAITING)
    received = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-received"]

    def __str__(self):
        return f"{self.title}, {self.lang}"
