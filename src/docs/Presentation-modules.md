MBK Backend — MBK Presentation Module

Project: MBK Backend
Document: Presentation Module System
Version: 1.0
Status: Presentation Management Completed — LiveSession Testing in Progress
Branch: master
Sprint: Presentation Management Foundation

1. Overview

The MBK Presentation Module provides presentation management functionality for authenticated users.

The module allows users to create, manage, discover, and access presentations according to presentation ownership, visibility, and authorization rules.

The module supports:

- Presentation creation
- Presentation updates
- Presentation details
- My Presentations
- Public presentation discovery
- Presentation categories and topics
- Presentation type management
- Presentation visibility
- Presentation scheduling
- Cover image upload and replacement
- Search and filtering
- Pagination
- Ownership validation
- Access control


2. Architecture

2.1 Presentation REST Architecture

React Native Client
│
▼
REST API
│
▼
Authentication Middleware
│
▼
Validation Middleware
│
▼
Presentation Controller
│
▼
Presentation Service
│
▼
Presentation Repository
│
▼
MongoDB

2.2 Media Upload Architecture

React Native Client
│
▼
Presentation Controller
│
▼
Presentation Cover Upload Middleware
│
▼
Presentation Service
│
▼
Cloudinary
│
▼
MongoDB Presentation Record

2.3 Architecture Responsibilities

Presentation Controller

- Handles HTTP requests and responses.
- Retrieves the authenticated user's ID.
- Passes request data to the Presentation Service.
- Returns standardized API responses.

Presentation Service

- Handles presentation business logic.
- Enforces ownership and access-control rules.
- Validates presentation operations.
- Coordinates presentation media management.

Presentation Repository

- Handles MongoDB presentation operations.
- Retrieves and updates presentation records.

Authentication Middleware

- Protects Presentation endpoints.
- Ensures that requests come from authenticated users.

Validation Middleware

- Validates request bodies and query parameters before controller execution.


3. REST API

Base URL:

"/api/v1/presentations"

All Presentation routes require authentication.

Authorization:

"Authorization: Bearer <ACCESS_TOKEN>"

3.1 Create Presentation

Request

"POST /"

Content-Type: multipart/form-data

Supported media field:

"coverImage"

Creates a new presentation for the authenticated user.

The controller passes the following information to the service:

- Authenticated presenter ID
- Request body
- Uploaded cover image, if provided

Success Response

HTTP Status: "201 Created"

{
  "success": true,
  "message": "Presentation created successfully.",
  "data": {}
}

3.2 Get Public Presentations

Request

"GET /"

Retrieves eligible presentations according to the public listing and visibility rules.

Supported query parameters

- "page"
- "limit"
- "type"
- "category"
- "search"

Query parameters are validated before reaching the controller.

The controller maps "type" to the service filter "presentationType".

Success Response

HTTP Status: "200 OK"

{
  "success": true,
  "message": "Presentations retrieved successfully.",
  "data": {}
}

3.3 Get My Presentations

Request

"GET /my"

Retrieves presentations belonging to the authenticated presenter.

Success Response

HTTP Status: "200 OK"

{
  "success": true,
  "message": "Your presentations retrieved successfully.",
  "data": []
}

3.4 Get Presentation Details

Request

"GET /:presentationId"

Retrieves an individual presentation.

The authenticated viewer ID and presentation ID are passed to the Presentation Service.

The service enforces the applicable presentation access-control rules.

Success Response

HTTP Status: "200 OK"

{
  "success": true,
  "message": "Presentation retrieved successfully.",
  "data": {}
}

3.5 Update Presentation

Request

"PATCH /:presentationId"

Content-Type: multipart/form-data

Supported media field:

"coverImage"

Updates an existing presentation owned by the authenticated presenter.

The controller passes:

- Presenter ID
- Presentation ID
- Request body
- Uploaded cover image, if provided

Success Response

HTTP Status: "200 OK"

{
  "success": true,
  "message": "Presentation updated successfully.",
  "data": {}
}


4. Presentation Types

The module supports:

- LIVE
- RECORDED

LIVE: Designed for live presentation sessions.

RECORDED: Designed for recorded presentation content.

The applicable business rules are enforced by the Presentation Service.


5. Presentation Visibility

Presentation visibility determines which users can access a presentation.

The visibility options are:

- PUBLIC
- CONNECTIONS
- PRIVATE

5.1 PUBLIC

Eligible authenticated users can view public presentations.

5.2 CONNECTIONS

Access is restricted to the presenter and users who have an accepted connection with the presenter.

5.3 PRIVATE

Only the presenter can access the presentation.

Additional Access Rules

- Draft presentations are restricted to their presenters.
- Cancelled presentations are restricted to their presenters.
- Unauthorized users must not access restricted presentations.
- Backend authorization must enforce visibility rules.


6. Presentation Media Management

The module supports presentation cover image management through Cloudinary.

The upload middleware uses:

"presentationCoverUpload.single("coverImage")"

Supported operations include:

- Upload cover image
- Replace an existing cover image
- Store cover image references
- Manage replaced media according to the media service rules


7. Presentation Scheduling and Validation

The Presentation Service enforces presentation scheduling and business rules.

Validation includes:

- Required presentation information
- Presentation type
- Category and topic
- Scheduling date
- Presentation duration
- Presentation ownership
- Supported presentation status rules

Scheduled live presentations must follow the scheduling constraints enforced by the service.


8. Database Design

Database: MongoDB
ODM: Mongoose

The Presentation model stores presentation information, ownership, scheduling, visibility, status, and media references.

Main data fields include:

- Presenter
- Title
- Description
- Category
- Topic
- Presentation type
- Status
- Visibility
- Cover image
- Scheduled date
- Duration
- Created date
- Updated date

Presentation indexes support listing, discovery, and scheduling queries.


9. Security and Authorization

The Presentation Module implements:

- Authentication middleware
- Authenticated user ID validation
- MongoDB ObjectId validation
- Presentation ownership checks
- Presentation visibility enforcement
- Presentation status validation
- Presentation type validation
- Scheduling validation
- Request body validation
- Query parameter validation
- Cover image upload handling

Users cannot update presentations they do not own.

Restricted presentations must not be exposed through unauthorized API requests or public listings.


10. Testing

10.1 Presentation Integration Tests

The integration tests cover:

- Public presentation access
- Private presentation access
- Accepted-connection access
- Draft presentation restrictions
- Cancelled presentation restrictions
- Public presentation feed
- Presentation request validation

10.2 Presentation Validation Tests

Validation tests cover:

- Request validation
- Unsupported presentation status changes
- Invalid presentation input

10.3 LiveSession Repository Tests

LiveSession repository integration testing is being conducted separately as part of Phase 3.

11. Current Scope

The completed Presentation Management foundation includes:

Presentation Management
│
├── Create Presentation
├── Get Public Presentations
├── Get My Presentations
├── Get Presentation Details
├── Update Presentation
├── Presentation Types
├── Presentation Visibility
├── Presentation Scheduling
├── Cover Image Management
├── Search and Filtering
└── Pagination


12. Future Development

The following features belong to subsequent development stages:

- Live Room
- Live Session Management
- Socket.IO real-time presentation communication
- Audience Management
- Raise Hand
- Speaker Requests
- Speaker Permissions
- Questions and Answers
- Comments and Likes
- Live Notifications
- Session Recording
- Recorded Presentation Replay
- Presentation Lifecycle Completion
- Coin Gift
These features will be documented separately as implementation and testing are completed.


Document End

MBK Backend — Presentation Module System v1.0