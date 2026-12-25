import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db, ensure_schema_migrations
from app.init_db import seed_default_categories
from app.main import app
from app.models.models import User, UserRole, MessageTemplate, SystemSetting
from app.security.auth import get_password_hash, create_access_token

SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)
    db = TestingSessionLocal()

    admin = User(
        username="nexus_admin_test",
        email="admin@test.com",
        full_name="P. Vishruth (Test Admin)",
        hashed_password=get_password_hash("TestAdminPass123"),
        role=UserRole.SUPER_ADMIN,
        is_active=True
    )
    db.add(admin)

    owner = User(
        username="balaji_owner_test",
        email="owner@test.com",
        full_name="Mukesh Kanodia (Test Owner)",
        hashed_password=get_password_hash("TestOwnerPass123"),
        role=UserRole.BUSINESS_OWNER,
        is_active=True
    )
    db.add(owner)

    promo_text = MessageTemplate(
        template_name="balaji_promo_text",
        category="MARKETING",
        language="en",
        header_type="NONE",
        body_text="Hello {{1}},\n\n{{2}}\n\nRegards,\nBALAJI TRADERS",
        footer_text="Reply STOP to unsubscribe",
        variables=["customer_name", "message_text"],
        approval_status="APPROVED",
        is_active=True
    )
    db.add(promo_text)

    promo_image = MessageTemplate(
        template_name="balaji_promo_image",
        category="MARKETING",
        language="en",
        header_type="IMAGE",
        header_text="Promotional Image",
        body_text="Hello {{1}},\n\n{{2}}\n\nRegards,\nBALAJI TRADERS",
        footer_text="Reply STOP to unsubscribe",
        variables=["customer_name", "message_text"],
        approval_status="APPROVED",
        is_active=True
    )
    db.add(promo_image)

    db.add(SystemSetting(key="whatsapp_provider", value="mock", description="Mock test"))
    db.add(SystemSetting(key="promo_text_template_name", value="balaji_promo_text"))
    db.add(SystemSetting(key="promo_image_template_name", value="balaji_promo_image"))
    db.add(SystemSetting(key="promo_template_language", value="en"))

    db.commit()
    seed_default_categories(db)
    db.close()
    yield
    Base.metadata.drop_all(bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def admin_headers():
    db = TestingSessionLocal()
    try:
        u = db.query(User).filter(User.username == "nexus_admin_test").first()
        tv = u.token_version if u else 1
        uid = u.id if u else 1
    finally:
        db.close()
    token = create_access_token(data={"sub": "nexus_admin_test", "role": UserRole.SUPER_ADMIN, "user_id": uid, "tv": tv})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def owner_headers():
    db = TestingSessionLocal()
    try:
        u = db.query(User).filter(User.username == "balaji_owner_test").first()
        tv = u.token_version if u else 1
        uid = u.id if u else 2
    finally:
        db.close()
    token = create_access_token(data={"sub": "balaji_owner_test", "role": UserRole.BUSINESS_OWNER, "user_id": uid, "tv": tv})
    return {"Authorization": f"Bearer {token}"}
