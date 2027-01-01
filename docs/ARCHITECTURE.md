# الهندسة وتدفق البيانات | Architecture and data flow

الخادم يقدّم نسخة React المبنية وواجهات API من العنوان نفسه. تستخدم الواجهة المسارات بعد علامة #. الواجهة لا تحتاج إلى خدمة Node مستقلة أثناء التشغيل. يستخدم OCR عملية Node قصيرة لقراءة النموذجين المحليين. تعرض المخططات بصيغة Mermaid داخل قارئ يدعمها.

The client and API share one origin. React handles hash routes. The Python process owns the API, database sessions and bounded job coordination. File content lives below a private storage root. Only public teaching assets are in the static build.

## مكوّنات النظام | Components

```mermaid
flowchart LR
  U[Browser] --> R[React and TypeScript]
  R --> C[Canvas 2D and layer history]
  R --> T[Three.js and WaveSurfer]
  R --> F[FastAPI]
  F --> A[Session and ownership checks]
  A --> P[OpenCV and Pillow photo rendering]
  A --> DB[(SQLAlchemy with SQLite or PostgreSQL)]
  A --> Q[Bounded task pool]
  Q --> W[Python child process]
  W --> O[Tesseract.js local OCR]
  W --> M[FFmpeg and Trimesh]
  P --> V[(Local media vault)]
  W --> V
  C -->|Scene JSON and composite PNG| F
```

## حالات الاستخدام | Use cases

```mermaid
flowchart LR
  G[Guest] --> E([Edit photos and export])
  G --> L([Try labs and inspect measurements])
  U[Account owner] --> E
  U --> L
  U --> H([Organize private collections])
  U --> S([Issue or revoke a timed link])
  V[Viewer with active link] --> X([Read selected item])
  C[Archivist] --> M([Change exhibit visibility])
  A[Administrator] --> M
  A --> P([Manage roles and status])
  B[Researcher] --> R([Export own reports])
```

## العلاقات | Relational model

```mermaid
erDiagram
  ROLES ||--o{ USERS : grants
  USERS ||--o{ SESSIONS : starts
  USERS ||--o{ CHALLENGES : requests
  USERS ||--o{ MEDIA_ASSETS : owns
  USERS ||--o{ ACTIVITY : receives
  USERS ||--o{ BACKUPS : records
  USERS ||--o{ COLLECTIONS : organizes
  USERS ||--o{ SHARE_LINKS : creates
  USERS ||--o{ PROCESSING_JOBS : starts
  MEDIA_ASSETS ||--o{ MEDIA_VERSIONS : derives
  MEDIA_ASSETS ||--o{ PROCESSING_JOBS : processes
  COLLECTIONS ||--o{ COLLECTION_ITEMS : orders
  MEDIA_ASSETS ||--o{ COLLECTION_ITEMS : appears
  MEDIA_ASSETS o|--o{ SHARE_LINKS : targets
  COLLECTIONS o|--o{ SHARE_LINKS : targets
  MEDIA_ASSETS {
    string id PK
    string owner FK
    string sha
    string dhash
    json info
    boolean trash
  }
  MEDIA_VERSIONS {
    string id PK
    string asset FK
    string parent
    json steps
    json report
    string sha
  }
  COLLECTION_ITEMS {
    string record FK
    string asset FK
    int position
  }
```

يضم `server/db.py` الجداول والمفاتيح. يوجد جدولان مستقلان للمعروضات وإعدادات النظام. تجمع `collections` الألبومات والأحداث والأشخاص والمشاريع والمسارات بحقل النوع. يُحفظ تصميم المحرّر في `media_versions.report.design`. مراجع صور الطبقات داخل JSON ويُفحص مالكها عند الحفظ. لن يُعاد تكوين التصميم إذا أزيلت إحدى صوره نهائيًا. لا تعتمد الملفات المسطحة على إعادة تكوين الطبقات.

The exhibit and system settings tables are independent. Collections carry a kind, ordered members and structured details. Layer dependencies are validated JSON references. Permanent deletion of a source may prevent scene restoration. The flattened output remains an independent file under its primary asset.

## حفظ تصميم | Upload and save

```mermaid
sequenceDiagram
  actor Student
  participant UI as React
  participant API as FastAPI
  participant CV as OpenCV and Pillow
  participant Vault
  Student->>UI: Select photo
  UI->>API: POST upload with session
  API->>Vault: Inspect, hash and store original
  API-->>UI: Asset ID and dimensions
  UI->>API: POST photo render with parameters
  API->>CV: Segment and adjust
  CV-->>UI: RGBA PNG via API
  Student->>UI: Draw, blend, crop
  UI->>API: POST photo save with scene and composite
  API->>API: Check dimensions, ownership, limits and format
  API->>CV: Encode derivative
  API->>Vault: Store derivative and create version record
  API-->>UI: Version ID and SHA-256
  UI->>API: Download by asset and version
```

## معالجة المختبر | Restoration sequence

```mermaid
sequenceDiagram
  participant Client
  participant API
  participant DB
  participant Worker
  Client->>API: Request pipeline
  API->>DB: Record queued job
  API-->>Client: Job ID
  API->>Worker: Schedule bounded subprocess
  Worker->>DB: Coordinator updates progress
  loop While pending
    Client->>API: Read job status
    API-->>Client: State and stage
  end
  alt Success
    Worker->>DB: Coordinator commits version and marks done
    Client->>API: Retrieve report and file
  else Cancel or failure
    Worker->>DB: Coordinator records terminal status
  end
```

## حدود التنفيذ | Execution boundaries

تتزامن طلبات معاينة الطبقات وحفظها مع الطلب نفسه. تُنفّذ عمليات الترميم الأطول في عمليات فرعية يراقبها الخادم، وتناقش الواجهة التقدم عبر استعلامات دورية. يتشارك التنفيذان حد تزامن قابلًا للضبط. يلغي الإقلاع القادم حالة المهام المتوقفة لئلا تبدو قيد التشغيل إلى الأبد. لا يوجد استئناف تلقائي لعمل منقطع.

Photo renders and saves are synchronous and bounded. Restoration jobs use a child process and polling. The coordinator tracks completion and cancellation. Startup marks interrupted work failed. Keep one application process per vault. The job pool and rate counters are process-local. A future distributed deployment would need shared coordination, worker isolation and object storage.
