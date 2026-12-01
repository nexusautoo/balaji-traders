# ARCHITECTURE DOCUMENTATION
## BALAJI TRADERS – WHATSAPP BUSINESS AUTOMATION PLATFORM
### Developed by NEXUS SOLUTIONS (Hyderabad)

```mermaid
graph TD
    subgraph Client Layer
        WebUI[React + Vite + TypeScript + Tailwind CSS]
        AdminDash[Super Admin Console - Nexus Solutions]
        OwnerDash[Business Owner Portal - Mukesh Kanodia]
    end

    subgraph API Layer (FastAPI)
        AuthRouter["/api/auth (JWT + Bcrypt)"]
        CustRouter["/api/customers"]
        InvRouter["/api/invoices"]
        TallyRouter["/api/tally (Excel / CSV Engine)"]
        MsgRouter["/api/messages"]
        CampRouter["/api/campaigns"]
        FestRouter["/api/festivals"]
        AutoRouter["/api/automation"]
        BillingRouter["/api/billing"]
        WebhookRouter["/api/webhooks/whatsapp"]
    end

    subgraph Business Logic & Engine
        TallyService[Tally Parser & Column Mapper]
        StatementService[Monday Statement Engine & Staleness Guard]
        CampaignService[Promotional Campaign Engine & 2/Mo Quota]
        FestivalService[Occasion Greetings Dispatcher]
        JobScheduler[APScheduler - Cron Asia/Kolkata]
    end

    subgraph Integration Layer
        MockProvider[Mock WhatsApp Simulator Engine]
        MetaCloudAPI[Official Meta WhatsApp Cloud API v21.0]
    end

    subgraph Persistence Layer
        DB[(PostgreSQL / SQLite Database)]
        Models[Users, Customers, Invoices, Messages, Campaigns, Billing, Audits]
    end

    WebUI --> AdminDash
    WebUI --> OwnerDash
    AdminDash --> AuthRouter
    OwnerDash --> AuthRouter

    AuthRouter --> DB
    CustRouter --> DB
    InvRouter --> DB
    BillingRouter --> DB

    TallyRouter --> TallyService
    TallyService --> DB

    AutoRouter --> StatementService
    JobScheduler --> StatementService
    JobScheduler --> FestivalService

    CampRouter --> CampaignService
    FestRouter --> FestivalService

    StatementService --> MockProvider
    StatementService --> MetaCloudAPI
    CampaignService --> MockProvider
    CampaignService --> MetaCloudAPI
    FestivalService --> MockProvider
    FestivalService --> MetaCloudAPI

    MetaCloudAPI -.->|Delivery Webhooks| WebhookRouter
    WebhookRouter --> DB
```

### Core Architecture Principles
1. **Separation of Concerns**: Complete decoupling between presentation (React Vite), REST endpoints (FastAPI routers), business rules (service classes), and background execution (APScheduler).
2. **Provider Agnostic WhatsApp Abstraction**: Unified `BaseWhatsAppProvider` allows seamless toggling between risk-free local simulation mode and live Meta Graph API production mode via a single setting.
3. **Idempotent Weekly Automation**: Every Monday statement job verifies that the ISO calendar week has not already completed sending. If the server is restarted during the week, duplicate statements are strictly prevented.
4. **Data Freshness Enforcement**: Automated statements check when the last Tally export was uploaded. If data exceeds 7 days old, the scheduler automatically blocks automated statements to prevent sending stale balances.
5. **Strict RBAC Security**: Server-side role dependency (`require_super_admin`) ensures the Business Owner can never access developer secrets, billing modifications, or audit logs.
