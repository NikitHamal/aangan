from django.urls import path, re_path
from shelf import views

urlpatterns = [
    path("api/page", views.article),
    path("", views.site, {"path": ""}),
    re_path(r"^(?P<path>.+)$", views.site),
]
