import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import app
from app.models.models import User, UserRole, MessageTemplate, SystemSetting, BillingRecord
from app.security.auth import get_password_hash, create_access_token

# In-memory test database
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
    db = TestingSessionLocal()

    # Seed Admin
    admin = User(
        username="nexus_admin_test",
        email="admin@test.com",
        full_name="P. Vishruth (Test Admin)",
        hashed_password=get_password_hash("TestAdminPass123"),
        role=UserRole.SUPER_ADMIN,
        is_active=True
    )
    db.add(admin)

    # Seed Owner
    owner = User(
        username="balaji_owner_test",
        email="owner@test.com",
        full_name="Mukesh Kanodia (Test Owner)",
        hashed_password=get_password_hash("TestOwnerPass123"),
        role=UserRole.BUSINESS_OWNER,
        is_active=True
    )
    db.add(owner)

    # Seed Statement Template
    tmpl = MessageTemplate(
        template_name="balaji_weekly_statement",
        meta_template_id="meta_stmt_test",
        category="UTILITY",
        language="en_US",
        body_text="Dear {{customer_name}}, your outstanding is ₹{{outstanding_amount}}.\n{{invoice_details}}",
        variables=["customer_name", "outstanding_amount", "invoice_details"],
        approval_status="APPROVED",
        is_active=True
    )
    db.add(tmpl)

    # Seed Promo Template
    promo = MessageTemplate(
        template_name="balaji_promotional_offer",
        meta_template_id="meta_promo_test",
        category="MARKETING",
        language="en_US",
        body_text="Dear {{customer_name}}, special discounts from Balaji Traders!",
        variables=["customer_name"],
        approval_status="APPROVED",
        is_active=True
    )
    db.add(promo)

    # Seed Festival Template
    fest = MessageTemplate(
        template_name="balaji_festival_greeting",
        meta_template_id="meta_fest_test",
        category="MARKETING",
        language="en_US",
        body_text="Dear {{customer_name}}, happy {{festival_name}} from Balaji Traders!",
        variables=["customer_name", "festival_name"],
        approval_status="APPROVED",
        is_active=True
    )
    db.add(fest)

    # Seed System Setting
    db.add(SystemSetting(key="whatsapp_provider", value="mock", description="Mock test"))

    db.commit()
    db.close()
    yield
    Base.metadata.drop_all(bind=engine)

def override_get_db():
    try:
        db = TestingSessionLocal()
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db

@pytest.fixture
def client():
    return TestClient(app)

@pytest.fixture
def admin_headers():
    token = create_access_token(data={"sub": "nexus_admin_test", "role": UserRole.SUPER_ADMIN, "user_id": 1})
    return {"Authorization": f"Bearer {token}"}

@pytest.fixture
def owner_headers():
    token = create_access_token(data={"sub": "balaji_owner_test", "role": UserRole.BUSINESS_OWNER, "user_id": 2})
    return {"Authorization": f"Bearer {token}"}
