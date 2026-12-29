from django.contrib.auth import views as auth
from django.urls import path, re_path
from shelf import views

urlpatterns = [
    path("api/layers", views.layers),
    path("api/layers/<slug:key>.aangan", views.layer_file, name="layer"),
    path("desk/", views.desk, name="desk"),
    path("desk/<slug:key>/", views.decide, name="decide"),
    path("desk/in", auth.LoginView.as_view(template_name="shelf/login.html"), name="login"),
    path("desk/out", auth.LogoutView.as_view(), name="logout"),
    path("", views.site, {"path": ""}, name="home"),
    re_path(r"^(?P<path>.+)$", views.site),
]
