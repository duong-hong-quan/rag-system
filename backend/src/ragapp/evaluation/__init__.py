"""Evaluation toolchain.

Evaluation CLIs run outside the FastAPI app, so nothing else imports every ORM model.
Import them here so SQLAlchemy can resolve string relationships (e.g. Document.project).
"""

import ragapp.persistence  # noqa: F401
