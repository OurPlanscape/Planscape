import logging
import os
import sys
from datetime import timedelta
from pathlib import Path

import boto3
import django_stubs_ext
import sentry_sdk
import urllib3
from corsheaders.defaults import default_headers
from decouple import Config, RepositoryEmpty, RepositoryEnv
from sentry_sdk.integrations.celery import CeleryIntegration
from sentry_sdk.integrations.django import DjangoIntegration
from sentry_sdk.integrations.logging import LoggingIntegration
from sentry_sdk.transport import HttpTransport
from utils.logging import NotInTestingFilter

try:
    config = Config(RepositoryEnv("../../.env"))
except FileNotFoundError:
    config = Config(RepositoryEmpty())
django_stubs_ext.monkeypatch()

TESTING_MODE = "test" in sys.argv or "pytest" in sys.modules
LOGLEVEL = config("LOGLEVEL", default="INFO", cast=str)

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Quick-start development settings - unsuitable for production
# See https://docs.djangoproject.com/en/4.1/howto/deployment/checklist/

# SECURITY WARNING: keep the secret key used in production secret!
SECRET_KEY = config("SECRET_KEY")

# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = config("PLANSCAPE_DEBUG", default=False, cast=bool)

ALLOWED_HOSTS: list[str] = str(config("PLANSCAPE_ALLOWED_HOSTS", default="*")).split(
    ","
)

# Application definition
PLANSCAPE_APPS = [
    "admin.apps.PlanscapeAdmin",
    "climate_foresight",
    "collaboration",
    "core",
    "datasets",
    "datastore",
    "funding_report",
    "impacts",
    "modules",
    "organizations",
    "planning",
    "realtime",
    "restrictions",
    "stands",
    "users",
    "utils",
    "workspaces",
]
INSTALLED_APPS = [
    "allauth",
    "allauth.account",
    "allauth.socialaccount",
    "channels",
    "corsheaders",
    "dj_rest_auth",
    "dj_rest_auth.registration",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.gis",
    "django.contrib.postgres",
    "django_extensions",
    "django_json_widget",
    "actstream",
    "password_policies",
    "rest_framework",
    "rest_framework_gis",
    "rest_framework_simplejwt",
    "rest_framework.authtoken",
    "drf_spectacular",
    "treebeard",
    "martor",
] + PLANSCAPE_APPS

# Middleware order matters because of layering dependencies
# https://docs.djangoproject.com/en/4.2/topics/http/middleware/#activating-middleware
MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "allauth.account.middleware.AccountMiddleware",
]

ROOT_URLCONF = "planscape.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [
            os.path.join(BASE_DIR, "templates"),
            os.path.join(BASE_DIR, "templates/allauth"),
            os.path.join(BASE_DIR, "templates/treebeard"),
        ],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "core.context_processors.environment_context",
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "planscape.wsgi.application"
ASGI_APPLICATION = "planscape.asgi.application"

PLANSCAPE_DATABASE_HOST = config("PLANSCAPE_DATABASE_HOST", default="localhost")
PLANSCAPE_DATABASE_PASSWORD = config("PLANSCAPE_DATABASE_PASSWORD", default="pass")
PLANSCAPE_DATABASE_USER = config("PLANSCAPE_DATABASE_USER", default="planscape")
PLANSCAPE_DATABASE_NAME = config("PLANSCAPE_DATABASE_NAME", default="planscape")
PLANSCAPE_DATABASE_PORT = config("PLANSCAPE_PORT", default=5432)
# Keep at 0 under ASGI: each request runs on a new thread, so persistent
# connections are never reused and pile up. Use the pool below instead.
PLANSCAPE_DATABASE_CONN_MAX_AGE = config(
    "PLANSCAPE_DATABASE_CONN_MAX_AGE", default=0, cast=int
)
PLANSCAPE_DATABASE_POOL_ENABLED = config(
    "PLANSCAPE_DATABASE_POOL_ENABLED", default=False, cast=bool
)
PLANSCAPE_DATABASE_POOL_MIN_SIZE = config(
    "PLANSCAPE_DATABASE_POOL_MIN_SIZE", default=1, cast=int
)
PLANSCAPE_DATABASE_POOL_MAX_SIZE = config(
    "PLANSCAPE_DATABASE_POOL_MAX_SIZE", default=4, cast=int
)
PLANSCAPE_DATABASE_POOL_TIMEOUT = config(
    "PLANSCAPE_DATABASE_POOL_TIMEOUT", default=30, cast=int
)

DATABASES = {
    "default": {
        "ENGINE": "django.contrib.gis.db.backends.postgis",
        "HOST": PLANSCAPE_DATABASE_HOST,
        "NAME": PLANSCAPE_DATABASE_NAME,
        "USER": PLANSCAPE_DATABASE_USER,
        "PASSWORD": PLANSCAPE_DATABASE_PASSWORD,
        "PORT": PLANSCAPE_DATABASE_PORT,
        # Pooling and CONN_MAX_AGE are mutually exclusive in Django.
        "CONN_MAX_AGE": (
            0 if PLANSCAPE_DATABASE_POOL_ENABLED else PLANSCAPE_DATABASE_CONN_MAX_AGE
        ),
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": (
            {
                "pool": {
                    "min_size": PLANSCAPE_DATABASE_POOL_MIN_SIZE,
                    "max_size": PLANSCAPE_DATABASE_POOL_MAX_SIZE,
                    "timeout": PLANSCAPE_DATABASE_POOL_TIMEOUT,
                }
            }
            if PLANSCAPE_DATABASE_POOL_ENABLED
            else {}
        ),
        "TEST": {
            "NAME": "auto_test",
        },
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
    {
        "NAME": "users.reused_password_validator.CustomReusedPasswordValidator",
        "OPTIONS": {
            "record_length": 10,
        },
    },
]


# Internationalization
# https://docs.djangoproject.com/en/4.1/topics/i18n/

LANGUAGE_CODE = "en-us"

TIME_ZONE = "UTC"

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/4.1/howto/static-files/

STATIC_URL = "/planscape-backend/static/"
DEFAULT_STATIC_ROOT = BASE_DIR / "compiled-static/"
STATIC_ROOT = config("STATIC_ROOT", DEFAULT_STATIC_ROOT.resolve())
STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"
# Default primary key field type
# https://docs.djangoproject.com/en/4.1/ref/settings/#default-auto-field

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

SPATIALITE_LIBRARY_PATH = "/opt/homebrew/lib/mod_spatialite.dylib"

CORS_ALLOWED_ORIGINS = str(
    config("PLANSCAPE_CORS_ALLOWED_ORIGINS", default="http://localhost:4200")
).split(",")
CSRF_TRUSTED_ORIGINS = CORS_ALLOWED_ORIGINS

CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = list(default_headers) + ["Set-Cookie"]

# Cross-Site Request Forgery protection settings
CSRF_USE_SESSIONS = False
CSRF_COOKIE_HTTPONLY = False
CSRF_HEADER_NAME = "CSRF_COOKIE"
SESSION_COOKIE_SECURE = config("SESSION_COOKIE_SECURE", default=False, cast=bool)
CSRF_COOKIE_SECURE = config("CSRF_COOKIE_SECURE", default=False, cast=bool)
CSRF_COOKIE_SAMESITE = None
SESSION_COOKIE_SAMESITE = None

# True if a non-logged-in user can save plans.
PLANSCAPE_GUEST_CAN_SAVE = True

# Authentication settings (dj-rest-auth)

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "dj_rest_auth.jwt_auth.JWTCookieAuthentication",
    ),
    "NON_FIELD_ERRORS_KEY": "global",
    "DEFAULT_FILTER_BACKENDS": [
        "planscape.filters.TrackedFilterBackend",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": None,
    "PAGE_SIZE": 50,
    "DATETIME_FORMAT": "%Y-%m-%dT%H:%M:%SZ",  # ISO 8601 format without microseconds
    "DATETIME_INPUT_FORMATS": [
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M:%SZ",  # Optional: to accept inputs with 'Z' indicating UTC time
    ],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "core.exception_handler.planscape_api_exception_handler",
}

REST_AUTH = {
    "USE_JWT": True,
    "JWT_AUTH_COOKIE": "my-app-auth",
    "JWT_AUTH_REFRESH_COOKIE": "my-refresh-token",
    "JWT_AUTH_REFRESH_COOKIE_PATH": "/",
    "JWT_AUTH_SAMESITE": "Lax",
    "JWT_AUTH_HTTPONLY": False,
    "OLD_PASSWORD_FIELD_ENABLED": True,
    "JWT_SERIALIZER_WITH_EXPIRATION": "dj_rest_auth.serializers.JWTSerializerWithExpiration",
    "REGISTER_SERIALIZER": "users.serializers.NameRegistrationSerializer",
    "PASSWORD_CHANGE_SERIALIZER": "users.serializers.CustomPasswordChangeSerializer",
    "PASSWORD_RESET_SERIALIZER": "users.serializers.CustomPasswordResetSerializer",
    "PASSWORD_RESET_CONFIRM_SERIALIZER": "users.serializers.CustomPasswordResetConfirmSerializer",
    "LANGUAGE_CODE": "en-us",
    "SESSION_LOGIN": True,
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(hours=3),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=90),
    "ROTATE_REFRESH_TOKENS": True,  # ensure the Refresh token is invalidated at each login
    "UPDATE_LAST_LOGIN": True,
}

AUTHENTICATION_BACKENDS = [
    "users.backends.PlanscapeAuthBackend",
    "django.contrib.auth.backends.ModelBackend",
]

# Who should receive internal alert emails
SUPPORT_EMAIL = config("SUPPORT_EMAIL", default="support@planscape.org")

# allauth

SITE_ID = 1
ACCOUNT_AUTHENTICATION_METHOD = "email"
ACCOUNT_EMAIL_REQUIRED = True
ALLOW_DELETE_USERS = config("ALLOW_DELETE_USERS", default=False, cast=bool)
ACCOUNT_EMAIL_VERIFICATION = str(
    config("ACCOUNT_EMAIL_VERIFICATION", default="mandatory")
)
ACCOUNT_EMAIL_SUBJECT_PREFIX = "[Planscape] "
ACCOUNT_LOGIN_ON_EMAIL_CONFIRMATION = True
ACCOUNT_LOGOUT_ON_GET = True
ACCOUNT_USERNAME_REQUIRED = False
LOGOUT_ON_PASSWORD_CHANGE = False
ACCOUNT_ADAPTER = "users.allauth_adapter.CustomAllauthAdapter"
PASSWORD_RESET_TIMEOUT = 1800  # 30 minutes.
if TESTING_MODE:
    # the cooldown lives in the shared cache, so it leaks between tests
    ACCOUNT_EMAIL_CONFIRMATION_COOLDOWN = 0

DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default="no-reply@planscape.org")
EMAIL_BACKEND = config(
    "EMAIL_BACKEND", default="django.core.mail.backends.smtp.EmailBackend"
)
EMAIL_HOST = config("EMAIL_HOST", default="smtp.google.com")
EMAIL_UNKNOWN_ACCOUNTS = True
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
EMAIL_PORT = config("EMAIL_PORT", cast=int, default=587)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default=DEFAULT_FROM_EMAIL)
EMAIL_HOST_PASSWORD = config("EMAIL_BACKEND_APP_PASSWORD", default="UNSET")


PLANSCAPE_BASE_URL = config("PLANSCAPE_BASE_URL", default="localhost")

SESSION_REMEMBER = True
SESSION_COOKIE_AGE = 60 * 60 * 24  # 24 hours
SESSION_EXPIRE_AT_BROWSER_CLOSE = False

# PostGIS constants. All raster data should be ingested with a common
# Coordinate Reference System (CRS).  The values below are those for the
# Regional Resource Kits: the CRS code used for the rasters, and the proj4
# representation of that coordinate system.
DEFAULT_CRS = 4269
RASTER_CRS = 3857

CRS_GEOPACKAGE_EXPORT = 4326

# The area of a raster pixel (in km-squared).
RASTER_PIXEL_AREA = 0.300 * 0.300

# This is the default CRS used when a geometry is missing one.

# Caching; this improves loading times especially for the boundary app.
REDIS_URL = config(
    "REDIS_URL", default=config("CACHEOPS_REDIS", "redis://localhost:6379/1")
)

CACHES = {
    "default": {
        "BACKEND": "django_redis.cache.RedisCache",
        "LOCATION": REDIS_URL,
        "OPTIONS": {"CLIENT_CLASS": "django_redis.client.DefaultClient"},
        "TIMEOUT": None,
    }
}

# How long (in seconds) an allowed Martin tile authorization is cached per user.
MARTIN_AUTH_CACHE_TIMEOUT = config("MARTIN_AUTH_CACHE_TIMEOUT", default=300, cast=int)

# Channels (WebSockets). The channel layer is what lets Celery workers publish
# events that the web process fans out to connected clients.
CHANNEL_LAYER_REDIS_URL = config("CHANNEL_LAYER_REDIS_URL", default=REDIS_URL)
if TESTING_MODE:
    CHANNEL_LAYERS = {
        "default": {"BACKEND": "channels.layers.InMemoryChannelLayer"},
    }
else:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                "hosts": [CHANNEL_LAYER_REDIS_URL],
                "capacity": 500,
                "expiry": 60,
            },
        }
    }

# Origins allowed to open a WebSocket. The browser sends the JWT cookie along
# with the handshake, so this is the CSRF check for WebSockets.
WEBSOCKET_ALLOWED_ORIGINS = str(
    config(
        "PLANSCAPE_WEBSOCKET_ALLOWED_ORIGINS",
        default=",".join(CORS_ALLOWED_ORIGINS),
    )
).split(",")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "[{asctime}] {levelname}: {name}.{message}",
            "style": "{",
        },
    },
    "filters": {
        "testing": {
            "()": NotInTestingFilter,
        }
    },
    "handlers": {
        "console": {
            "level": LOGLEVEL,
            "formatter": "verbose",
            "class": "logging.StreamHandler",
            "filters": ["testing"],
        },
    },
    "root": {
        "handlers": ["console"],
        "level": LOGLEVEL,
    },
}


ENV = config("ENV", "dev")
PROVIDER = config("PROVIDER", "aws", cast=str).lower()
SENTRY_DSN = config("SENTRY_DSN", None)
SENTRY_DEBUG = config("SENTRY_DEBUG", default=False, cast=bool)
SENTRY_TIMEOUT = config("SENTRY_TIMEOUT", default=10.0, cast=float)
SENTRY_CONNECT_TIMEOUT = config("SENTRY_CONNECT_TIMEOUT", default=2.0, cast=float)
SENTRY_MAX_RETRIES = config("SENTRY_MAX_RETRIES", default=3, cast=int)
SENTRY_RETRY_BACKOFF = config("SENTRY_RETRY_BACKOFF", default=0.25, cast=float)
SENTRY_QUEUE_SIZE = config("SENTRY_QUEUE_SIZE", default=100, cast=int)


class RetryingSentryHttpTransport(HttpTransport):
    def _get_pool_options(self):
        options = super()._get_pool_options()
        options["timeout"] = urllib3.Timeout(
            connect=SENTRY_CONNECT_TIMEOUT,
            read=SENTRY_TIMEOUT,
        )
        options["retries"] = urllib3.Retry(
            total=SENTRY_MAX_RETRIES,
            connect=SENTRY_MAX_RETRIES,
            read=SENTRY_MAX_RETRIES,
            other=SENTRY_MAX_RETRIES,
            backoff_factor=SENTRY_RETRY_BACKOFF,
            status_forcelist=(500, 502, 503, 504),
            allowed_methods=None,
            raise_on_status=False,
        )
        return options


if SENTRY_DSN is not None:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[
            DjangoIntegration(),
            CeleryIntegration(),
            # logger.exception()/logger.error() calls become Sentry events. This is
            # the only path for errors that are caught and not re-raised in tasks.
            LoggingIntegration(level=logging.INFO, event_level=logging.ERROR),
        ],
        send_default_pii=True,
        environment=ENV,
        profiles_sample_rate=0.1,
        traces_sample_rate=0.05,
        debug=SENTRY_DEBUG,
        transport=RetryingSentryHttpTransport,
        keep_alive=True,
        shutdown_timeout=SENTRY_TIMEOUT,
        transport_queue_size=SENTRY_QUEUE_SIZE,
    )

# Planning area settings
OVERSIZE_PLANNING_AREA_ACRES = config(
    "OVERSIZE_PLANNING_AREA_ACRES", 13_000_000, cast=int
)

# Scenario planning settings
DEFAULT_MAX_PROJECT_COUNT = config("DEFAULT_MAX_PROJECT_COUNT", 10, cast=int)
MIN_AREA_PROJECT_SMALL = config("MIN_AREA_PROJECT_SMALL", 9.884, cast=int)
MIN_AREA_PROJECT_MEDIUM = config("MIN_AREA_PROJECT_MEDIUM", 98.84, cast=int)
MIN_AREA_PROJECT_LARGE = config("MIN_AREA_PROJECT_LARGE", 494.2, cast=int)
# Forsys settings
FORSYS_PATCHMAX_SCRIPT = BASE_DIR / "rscripts" / "forsys.R"
FORSYS_SDW = config("FORSYS_SDW", 0.5, cast=float)
FORSYS_EPW = config("FORSYS_EPW", 0.5, cast=float)
FORSYS_EXCLUSION_LIMIT = config("FORSYS_EXCLUSION_LIMIT", 0.5, cast=float)
FORSYS_SAMPLE_FRACTION = config("FORSYS_SAMPLE_FRAC", 0.1, cast=float)

# FORSYS API
FORSYS_USE_CLOUD_RUN_JOB = config("FORSYS_USE_CLOUD_RUN_JOB", False, cast=bool)
FORSYS_PLUMBER_URL = config("FORSYS_PLUMBER_URL", "http://forsys:8001/")
FORSYS_PLUMBER_TIMEOUT = config("FORSYS_PLUMBER_TIMEOUT", 600, cast=int)  # 10m
GCP_PROJECT = config("GCP_PROJECT", "planscape-23d66")
FORSYS_CLOUD_RUN_JOB_NAME = config("FORSYS_CLOUD_RUN_JOB_NAME", "forsys-dev")
FORSYS_CLOUD_RUN_REGION = config("FORSYS_CLOUD_RUN_REGION", "us-central1")
FORSYS_CLOUD_RUN_API_TIMEOUT = config("FORSYS_CLOUD_RUN_API_TIMEOUT", 60, cast=int)

# Cloud Run Job that runs Django management commands
DJANGO_CLOUD_RUN_JOB_NAME = config(
    "DJANGO_CLOUD_RUN_JOB_NAME", "planscape-django-cmd-dev"
)
DJANGO_CLOUD_RUN_JOB_CONTAINER = config(
    "DJANGO_CLOUD_RUN_JOB_CONTAINER", "planscape-backend-django"
)
DJANGO_CLOUD_RUN_REGION = config("DJANGO_CLOUD_RUN_REGION", "us-central1")
DJANGO_CLOUD_RUN_API_TIMEOUT = config("DJANGO_CLOUD_RUN_API_TIMEOUT", 60, cast=int)
# how long to wait for a Django Cloud Run Job execution when the caller needs
# its result (e.g. TWIG imports), and how often to check on it
DJANGO_CLOUD_RUN_WAIT_TIMEOUT = config("DJANGO_CLOUD_RUN_WAIT_TIMEOUT", 3600, cast=int)
DJANGO_CLOUD_RUN_POLL_INTERVAL = config("DJANGO_CLOUD_RUN_POLL_INTERVAL", 15, cast=int)
# process workspace uploads and other datalayer ingestion (datalayer_uploaded)
# on the Django Cloud Run Job instead of Celery
DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB = config(
    "DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB", False, cast=bool
)

# TODO: Move this to a conf file that R can read?
OUTPUT_DIR = config("FORSYS_OUTPUT_DIR", default=BASE_DIR / "output")

DEFAULT_ESTIMATED_COST = config("DEFAULT_ESTIMATED_COST", 2470, cast=float)
# CACHEOPS
CACHEOPS_REDIS = config("CACHEOPS_REDIS", "redis://localhost:6379/1")
DEFAULT_CACHE_TTL = config("DEFAULT_CACHE_TTL", 5 * 60, cast=int)  # 5 minutes default
FIND_ANYTHING_TTL = config("FIND_ANYTHING_TTL", DEFAULT_CACHE_TTL)
BROWSE_DATASETS_TTL = config("BROWSE_DATASETS_TTL", DEFAULT_CACHE_TTL)
MODULE_DATASETS_TTL = config("MODULE_DATASETS_TTL", 86400, cast=int)  # 1 day
CATEGORY_PATH_TTL = config("CATEGORY_PATH_TTL", 3600)  # 1 hour
S3_PUBLIC_URL_TTL = config("S3_PUBLIC_URL_TTL", 3600)  # 1 hour
GCS_PUBLIC_URL_TTL = config("GCS_PUBLIC_URL_TTL", 3600, cast=int)  # 1 hour
GCS_DEFAULT_CACHE_MAX_AGE = config(
    "GCS_DEFAULT_CACHE_MAX_AGE", 86400, cast=int
)  # 1 day
GCS_DEFAULT_CACHE_DIRECTIVES = config(
    "GCS_DEFAULT_CACHE_DIRECTIVES",
    f"public, max-age={GCS_DEFAULT_CACHE_MAX_AGE}, immutable",
    cast=str,
)
SUB_UNITS_DETAILS_TTL = config("GCS_PUBLIC_URL_TTL", 86400, cast=int)  # 1 day

# CELERY
CELERY_BROKER_URL = config("CELERY_BROKER_URL", "redis://localhost:6379/0")

CELERY_RESULT_BACKEND = config("CELERY_RESULT_BACKEND", "redis://localhost:6379/0")
CELERY_RESULT_ACCEPT_CONTENT = ("json",)
# fetches ONE task at a time
CELERY_WORKER_PREFETCH_MULTIPLIER = config(
    "CELERY_WORKER_PREFETCH_MULTIPLIER", 1, cast=int
)
CELERY_WORKER_MAX_TASKS_PER_CHILD = config(
    "CELERY_WORKER_MAX_TASKS_PER_CHILD", 20, cast=int
)
CELERY_TASK_DEFAULT_QUEUE = "default"
# if not specified here it will be sent to the default queue
CELERY_TASK_AUTODISCOVER = True

CELERY_TASK_ROUTES = {
    "planning.tasks.send_weekly_new_users_report": {
        "queue": "default",
    },
    "planning.tasks.*": {
        "queue": "forsys",
    },
    "planning.tasks.trigger_scenario_post_processing": {
        "queue": "geopackage",
    },
    "planning.tasks.async_scenario_post_processing": {
        "queue": "geopackage",
    },
    "planning.tasks.trigger_geopackage_generation": {
        "queue": "geopackage",
    },
    "planning.tasks.async_generate_scenario_geopackage": {
        "queue": "geopackage",
    },
    "planning.tasks.async_create_stands": {
        "queue": "planning-stand-creation",
    },
    "planning.tasks.async_set_planning_area_status": {
        "queue": "planning-stand-creation"
    },
    "planning.tasks.async_calculate_stand_metrics": {
        "queue": "planning-stand-metrics",
    },
    "planning.tasks.async_calculate_stand_metrics_with_stand_list": {
        "queue": "planning-stand-metrics",
    },
    "planning.tasks.async_calculate_vector_metrics": {
        "queue": "planning-stand-metrics",
    },
    "impacts.tasks.*": {
        "queue": "impacts",
    },
    "climate_foresight.tasks.*": {
        "queue": "climate-foresight",
    },
    "datasets.tasks.process_uploaded_datalayer": {
        "queue": "datalayer-uploads",
    },
}

CELERY_ALWAYS_EAGER = config("CELERY_ALWAYS_EAGER", False)
CATALOG_BACKUP_CRON = config("CATALOG_BACKUP_CRON", default=None)
CATALOG_RESTORE_CRON = config("CATALOG_RESTORE_CRON", default=None)

FORISK_MILLS_CRON = config("FORISK_MILLS_CRON", default=None)
FORISK_MILLS_DATASET_NAME = config(
    "FORISK_MILLS_DATASET_NAME", default="Mills & Other Biomass Facilities"
)
FORISK_MILLS_SUB_KEY = config(
    "FORISK_MILLS_SUB_KEY",
    default=config("FORISK_SUB_KEY", default=None),
)
FORISK_MILLS_USER_KEY = config(
    "FORISK_MILLS_USER_KEY",
    default=config("FORISK_USER_KEY", default=None),
)
FORISK_MILLS_API_URL = config("FORISK_MILLS_API_URL", default=None)
FORISK_MILLS_TIMEOUT = config("FORISK_MILLS_TIMEOUT", default=120, cast=int)
FORISK_MILLS_PLANSCAPE_ORG_ID = config(
    "FORISK_MILLS_PLANSCAPE_ORG_ID", default=1, cast=int
)

TWIG_TREATMENTS_CRON = config("TWIG_TREATMENTS_CRON", default=None)
TWIG_TREATMENTS_DATASET_NAME = config(
    "TWIG_TREATMENTS_DATASET_NAME",
    default="Treatments",
)
TWIG_TREATMENTS_API_URL = config(
    "TWIG_TREATMENTS_API_URL",
    default=(
        "https://gis.reshapewildfire.org/arcgis/rest/services/Hosted/"
        "Treatment_Index_View/FeatureServer/0"
    ),
)
TWIG_TREATMENTS_TIMEOUT = config("TWIG_TREATMENTS_TIMEOUT", default=120, cast=int)
TWIG_TREATMENTS_PAGE_SIZE = config("TWIG_TREATMENTS_PAGE_SIZE", default=1000, cast=int)
TWIG_TREATMENTS_PLANSCAPE_ORG_ID = config(
    "TWIG_TREATMENTS_PLANSCAPE_ORG_ID",
    default=1,
    cast=int,
)
TWIG_TREATMENTS_STATUS_FILTER = config(
    "TWIG_TREATMENTS_STATUS_FILTER",
    default=None,
)

TREATMENTS_TEST_FIXTURES_PATH = BASE_DIR / "scenario_fixtures"

SHARED_LINKS_NUM_DAYS_VALID = 60
CRONJOBS = [
    ("0 0 * * *", "planning.cron.delete_old_shared_links"),  # Runs at midnight daily
]

REPORT_RECIPIENT_EMAIL = config("REPORT_RECIPIENT_EMAIL", default=DEFAULT_FROM_EMAIL)

WEEKLY_NEW_USERS_REPORT_ENABLED = config(
    "WEEKLY_NEW_USERS_REPORT_ENABLED", default=False, cast=bool
)

WEEKLY_NEW_USERS_REPORT_EMAIL = config(
    "WEEKLY_NEW_USERS_REPORT_EMAIL",
    default="signups@planscape.org",
)

WEEKLY_FUNDING_REPORT_USERS_REPORT_ENABLED = config(
    "WEEKLY_FUNDING_REPORT_USERS_REPORT_ENABLED",
    default=False,
    cast=bool,
)

WEEKLY_FUNDING_REPORT_USERS_REPORT_EMAIL = config(
    "WEEKLY_FUNDING_REPORT_USERS_REPORT_EMAIL",
    default="signups@planscape.org",
)

AREA_SRID = 5070
# Global hex grid origin (EPSG:5070) used to align ALL dynamic stands
HEX_GRID_ORIGIN_X = config("HEX_GRID_ORIGIN_X", default=-2356881.4306262177, cast=float)
HEX_GRID_ORIGIN_Y = config("HEX_GRID_ORIGIN_Y", default=1242364.3072737672, cast=float)
CONVERSION_SQM_ACRES = 4046.8564213562374

ACTSTREAM_SETTINGS = {
    "USE_JSONFIELD": True,
    "FETCH_RELATIONS": True,
    "GFK_FETCH_DEPTH": 1,
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Planscape API",
    "DESCRIPTION": "Planscape is a project that allows regional planners to determine the best locations & interventions to the landscape based on hard data.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

BACKUPS_PATH = config("BACKUPS_PATH", "/mnt/backups")
S3_BUCKET = config("S3_BUCKET", "planscape-control-dev")
AWS_ACCESS_KEY_ID = config("AWS_ACCESS_KEY_ID", default=None)
AWS_SECRET_ACCESS_KEY = config("AWS_SECRET_ACCESS_KEY", default=None)
AWS_DEFAULT_REGION = config("AWS_DEFAULT_REGION", "us-west-2")
AWS_S3_ENDPOINT_URL = config("AWS_S3_ENDPOINT_URL", default=None)
UPLOAD_EXPIRATION_TTL = config("UPLOAD_EXPIRATION_TTL", default=3600, cast=int)
DATALAYERS_FOLDER = "datalayers"
DATALAYER_UPLOAD_MAX_BYTES = config(
    "DATALAYER_UPLOAD_MAX_BYTES", default=2 * 1024**3, cast=int
)
DATALAYER_UPLOAD_PENDING_TTL_HOURS = config(
    "DATALAYER_UPLOAD_PENDING_TTL_HOURS", default=24, cast=int
)
DATALAYER_UPLOAD_PROCESSING_TTL_HOURS = config(
    "DATALAYER_UPLOAD_PROCESSING_TTL_HOURS", default=2, cast=int
)
# Pub/Sub push subscription that delivers GCS object-finalize notifications.
GCS_PUSH_AUDIENCE = config("GCS_PUSH_AUDIENCE", default=None)
GCS_PUSH_SERVICE_ACCOUNT = config("GCS_PUSH_SERVICE_ACCOUNT", default=None)
GEOPACKAGES_FOLDER = "geopackages"
TEMP_GEOPACKAGE_FOLDER = config(
    "TEMP_GEOPACKAGE_FOLDER", default="/tmp/planscape/geopackages"
)
GCS_BUCKET = config("GCS_BUCKET", "planscape-datastore-dev")
GCS_MEDIA_BUCKET = config("GCS_MEDIA_BUCKET", f"planscape-media-{ENV}")
# Cloud CDN in front of the datastore bucket. Only used with the RASTER_CDN flag.
RASTER_CDN_BASE_URL = config("RASTER_CDN_BASE_URL", default=None)
RASTER_CDN_KEY_NAME = config("RASTER_CDN_KEY_NAME", default=None)
RASTER_CDN_SIGNING_KEY = config("RASTER_CDN_SIGNING_KEY", default=None)
RASTER_CDN_URL_WINDOW_DAYS = config("RASTER_CDN_URL_WINDOW_DAYS", default=15, cast=int)
GOOGLE_APPLICATION_CREDENTIALS_FILE = config(
    "GOOGLE_APPLICATION_CREDENTIALS_FILE", default=None
)
STORAGE_SERVICE_ACCOUNT = config("STORAGE_SERVICE_ACCOUNT", default=None)
MOUNTED_DATASTORE_BUCKET_ROOT = config("MOUNTED_DATASTORE_BUCKET_ROOT", default=None)

if AWS_ACCESS_KEY_ID:
    os.environ["AWS_ACCESS_KEY_ID"] = str(AWS_ACCESS_KEY_ID)
if AWS_SECRET_ACCESS_KEY:
    os.environ["AWS_SECRET_ACCESS_KEY"] = str(AWS_SECRET_ACCESS_KEY)
if AWS_DEFAULT_REGION:
    os.environ["AWS_DEFAULT_REGION"] = str(AWS_DEFAULT_REGION)
if AWS_S3_ENDPOINT_URL:
    os.environ["AWS_S3_ENDPOINT"] = str(AWS_S3_ENDPOINT_URL)

if GOOGLE_APPLICATION_CREDENTIALS_FILE:
    os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = str(
        GOOGLE_APPLICATION_CREDENTIALS_FILE
    )


boto3.set_stream_logger(name="botocore.credentials", level=logging.ERROR)

MAIN_ORG_NAME = config("MAIN_ORG_NAME", default="Spatial Informatics Group")

GDAL_NUM_THREADS = config("GDAL_NUM_THREADS", default="4", cast=str)
GDAL_CACHE_MAX = config("GDAL_CACHE_MAX", "15%")
CPL_DEBUG = config("CPL_DEBUG", False, cast=bool)
OGR2OGR_TIMEOUT = config("OGR2OGR_TIMEOUT", 600)  # 10m
ZIP_TIMEOUT = config("ZIP_TIMEOUT", 600)  # 10m
ADMIN_URL_PREFIX = config("ADMIN_URL_PREFIX", "admin")
FEATURE_FLAG_S3_PROXY = config("FEATURE_FLAG_S3_PROXY", False, cast=bool)

# MIXPANEL config
MIXPANEL_INTEGRATION = config("MIXPANEL_INTEGRATION", default=False, cast=bool)
MIXPANEL_PROJECT_TOKEN = config("MIXPANEL_PROJECT_TOKEN", "fake-mixpanel-project-token")

# MARTOR (ADMIN MARKDOWN EDITOR)
MARTOR_TOOLBAR_BUTTONS = [
    "bold",
    "italic",
    "heading",
    "link",
    "toggle-maximize",
    "help",
]

DEFAULT_ORGANIZATION_NAME = "Spatial Informatics Group"
DEFAULT_ADMIN_EMAIL = "admin@planscape.org"
DEFAULT_BASELAYERS_DATASET_ID = 999
CLIMATE_FORESIGHT_DATASET_ID = 1050


FEATURE_FLAGS = config(
    "FEATURE_FLAGS", default="", cast=lambda x: list(set(x.split(",")))
)

STAND_METRICS_PAGE_SIZE = config("STAND_METRICS_PAGE_SIZE", default=5000, cast=int)
IMPACTS_STAND_BATCH_SIZE = config("IMPACTS_STAND_BATCH_SIZE", default=1000, cast=int)
AVAILABLE_STANDS_SIMPLIFY_TOLERANCE = config(
    "AVAILABLE_STANDS_SIMPLIFY_TOLERANCE", default=100, cast=int
)

DEFAULT_NUMBER_OF_FEATURES_PRIORITIZE_SUB_UNITS = config(
    "DEFAULT_NUMBER_OF_FEATURES_PRIORITIZE_SUB_UNITS", default=10, cast=int
)

E2E_TESTS_ENABLED = config("E2E_TESTS_ENABLED", default=False, cast=bool)
STAND_METRICS_API_URL = config(
    "STAND_METRICS_API_URL",
    "https://stand-metrics-test-537855483895.us-central1.run.app/",
)

# RequestsSessionWrap settings
REQUESTS_RETRIES = config("REQUESTS_RETRIES", default=3, cast=int)
REQUESTS_BACKOFF_FACTOR = config("REQUESTS_BACKOFF_FACTOR", default=1, cast=float)

# DJANGO
# 2621440 * 10 = 25Mb
DATA_UPLOAD_MAX_MEMORY_SIZE = config(
    "DATA_UPLOAD_MAX_MEMORY_SIZE",
    default=2621440 * 10,
    cast=int,
)

RETURNING_USER_THRESHOLD_DAYS = config(
    "RETURNING_USER_THRESHOLD_DAYS", default=30, cast=int
)

DELETE_ENTRIES_AFTER_LAST_RESTORE = config(
    "DELETE_ENTRIES_AFTER_LAST_RESTORE", default=False, cast=bool
)

# BURN EMULATOR

BURN_EMULATOR_API_URL = config(
    "BURN_EMULATOR_API_URL",
    default="https://burn-emulator-test-537855483895.us-central1.run.app/",
)
BURN_EMULATOR_PROJECT_AREAS = config(
    "BURN_EMULATOR_PROJECT_AREAS", default=True, cast=bool
)