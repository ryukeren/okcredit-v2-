export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'OkCredit v2 API — Phase 1 to Phase 4',
    version: '2.0.0-phase4',
    description:
      'Production-hardened multi-tenant wholesale API: Argon2id sessions, strict fail-closed PostgreSQL RLS, immutable customer ledger, payments & allocations, analytics, and append-only audit logs.',
  },
  servers: [{ url: '/api/v1', description: 'API v1 Base' }],
  tags: [
    { name: 'Health', description: 'Service and PostgreSQL connectivity' },
    { name: 'Auth', description: 'Owner registration, login, logout, current session' },
    { name: 'Invitations', description: 'Single-use time-limited staff invitation tokens' },
    { name: 'Staff', description: 'Tenant team directory and activation controls (Owner only)' },
    { name: 'Customers', description: 'Retailer directory, credit limits, and archival (Owner only)' },
    { name: 'Products', description: 'Wholesale SKU catalog and pricing (Owner only)' },
    { name: 'Inventory', description: 'Audited stock movements, alerts, and thresholds (Owner only)' },
    { name: 'Orders', description: 'Atomic order creation, history, and reversal-aware cancellation (Owner only)' },
    { name: 'Deliveries', description: 'Owner dispatch & rescheduling + Staff delivery queue' },
    { name: 'Payments', description: 'Customer payments, multi-order & advance allocations (Owner only)' },
    { name: 'Ledger', description: 'Immutable customer ledger, statements, adjustments & reconciliation (Owner only)' },
    { name: 'Reports', description: 'Owner-facing sales, collections, outstanding & product reports' },
    { name: 'Analytics', description: 'Financial dashboard KPIs and time-series datasets' },
    { name: 'Audit Logs', description: 'Append-only tenant security & operational activity audit trail (Owner only)' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'okcredit_sid',
        description: 'HTTP-only server-managed session cookie',
      },
      csrfHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'x-csrf-token',
        description: 'Session-bound CSRF token required for state-changing authenticated calls',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'UNAUTHORIZED' },
              message: { type: 'string', example: 'Authentication required.' },
            },
          },
        },
      },
      RegisterOwnerRequest: {
        type: 'object',
        required: ['fullName', 'businessName', 'username', 'password', 'confirmPassword'],
        properties: {
          fullName: { type: 'string' },
          businessName: { type: 'string' },
          username: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          password: { type: 'string', format: 'password', minLength: 8 },
          confirmPassword: { type: 'string', format: 'password', minLength: 8 },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['identifier', 'password'],
        properties: {
          identifier: { type: 'string' },
          password: { type: 'string', format: 'password' },
        },
      },
      CreateInvitationRequest: {
        type: 'object',
        required: ['inviteeName'],
        properties: {
          inviteeName: { type: 'string' },
          inviteeEmail: { type: 'string', format: 'email' },
          inviteePhone: { type: 'string' },
          staffTitle: { type: 'string' },
          expiresInHours: { type: 'integer', minimum: 1, maximum: 168 },
        },
      },
      AcceptInvitationRequest: {
        type: 'object',
        required: ['token', 'username', 'password', 'confirmPassword'],
        properties: {
          token: { type: 'string' },
          fullName: { type: 'string' },
          username: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          password: { type: 'string', format: 'password' },
          confirmPassword: { type: 'string', format: 'password' },
        },
      },
      CustomerRequest: {
        type: 'object',
        required: ['businessName'],
        properties: {
          businessName: { type: 'string' },
          contactPerson: { type: 'string' },
          phone: { type: 'string' },
          email: { type: 'string', format: 'email' },
          address: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          postalCode: { type: 'string' },
          creditLimit: { type: 'number', minimum: 0 },
          openingBalance: { type: 'number', minimum: 0 },
          isActive: { type: 'boolean' },
        },
      },
      ProductRequest: {
        type: 'object',
        required: ['sku', 'name', 'sellingPrice', 'costPrice'],
        properties: {
          sku: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          unit: { type: 'string', example: 'bag' },
          sellingPrice: { type: 'number', minimum: 0 },
          costPrice: { type: 'number', minimum: 0 },
          initialStock: { type: 'integer', minimum: 0 },
          minStockLevel: { type: 'integer', minimum: 0 },
          isActive: { type: 'boolean' },
        },
      },
      StockMovementRequest: {
        type: 'object',
        required: ['productId', 'action', 'quantity'],
        properties: {
          productId: { type: 'string', format: 'uuid' },
          action: { type: 'string', enum: ['ADD', 'REDUCE', 'ADJUST'] },
          quantity: { type: 'integer' },
          notes: { type: 'string' },
        },
      },
      CreateOrderRequest: {
        type: 'object',
        required: ['customerId', 'items'],
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              required: ['productId', 'quantity'],
              properties: {
                productId: { type: 'string', format: 'uuid' },
                quantity: { type: 'integer', minimum: 1 },
              },
            },
          },
          discountAmount: { type: 'number', minimum: 0 },
          notes: { type: 'string' },
          scheduledAt: { type: 'string', format: 'date-time' },
          dueDate: { type: 'string', format: 'date-time' },
        },
      },
      CancelOrderRequest: {
        type: 'object',
        required: ['reason'],
        properties: {
          reason: { type: 'string', minLength: 3 },
          resolution: { type: 'string', enum: ['CREDIT_TO_BALANCE', 'REFUND_CUSTOMER'] },
          refundMethod: { type: 'string', enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] },
          refundReference: { type: 'string' },
        },
      },
      RecordPaymentRequest: {
        type: 'object',
        required: ['customerId', 'amount', 'paymentMethod'],
        properties: {
          customerId: { type: 'string', format: 'uuid' },
          amount: { type: 'number', exclusiveMinimum: 0 },
          paymentMethod: { type: 'string', enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] },
          paymentReference: { type: 'string' },
          notes: { type: 'string' },
          paymentDate: { type: 'string', format: 'date-time' },
          isAdvancePayment: { type: 'boolean', default: false },
          allocationMode: { type: 'string', enum: ['MANUAL', 'FIFO', 'UNALLOCATED'], default: 'MANUAL' },
          allocations: {
            type: 'array',
            items: {
              type: 'object',
              required: ['orderId', 'amount'],
              properties: {
                orderId: { type: 'string', format: 'uuid' },
                amount: { type: 'number', exclusiveMinimum: 0 },
              },
            },
          },
          idempotencyKey: { type: 'string' },
        },
      },
      AllocatePaymentRequest: {
        type: 'object',
        required: ['allocations'],
        properties: {
          allocations: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['orderId', 'amount'],
              properties: {
                orderId: { type: 'string', format: 'uuid' },
                amount: { type: 'number', exclusiveMinimum: 0 },
              },
            },
          },
        },
      },
      LedgerAdjustmentRequest: {
        type: 'object',
        required: ['entryType', 'amount', 'description'],
        properties: {
          entryType: { type: 'string', enum: ['CREDIT_NOTE', 'DEBIT_ADJUSTMENT', 'REVERSAL'] },
          direction: { type: 'string', enum: ['DEBIT', 'CREDIT'] },
          amount: { type: 'number', exclusiveMinimum: 0 },
          description: { type: 'string', minLength: 3 },
          referenceNumber: { type: 'string' },
          referenceId: { type: 'string' },
          idempotencyKey: { type: 'string' },
        },
      },
      AssignDeliveryRequest: {
        type: 'object',
        required: ['assignedStaffId'],
        properties: {
          assignedStaffId: { type: 'string', format: 'uuid' },
          scheduledAt: { type: 'string', format: 'date-time' },
          notes: { type: 'string' },
        },
      },
      UpdateDeliveryStatusRequest: {
        type: 'object',
        required: ['deliveryStatus'],
        properties: {
          deliveryStatus: {
            type: 'string',
            enum: ['SCHEDULED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'CANCELLED'],
          },
          notes: { type: 'string' },
        },
      },
      RescheduleDeliveryRequest: {
        type: 'object',
        properties: {
          scheduledAt: { type: 'string', format: 'date-time' },
          assignedStaffId: { type: 'string', format: 'uuid', nullable: true },
          notes: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: { tags: ['Health'], summary: 'Check API and PostgreSQL readiness', responses: { '200': { description: 'Healthy' } } },
    },
    '/auth/register-owner': {
      post: {
        tags: ['Auth'],
        summary: 'Register new tenant + owner user',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RegisterOwnerRequest' } } } },
        responses: { '201': { description: 'Created' }, '409': { description: 'Duplicate username/email' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate via username/email and password',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } } },
        responses: { '200': { description: 'Signed in' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/auth/logout': {
      post: { tags: ['Auth'], summary: 'Revoke session', security: [{ cookieAuth: [], csrfHeader: [] }], responses: { '200': { description: 'Signed out' } } },
    },
    '/auth/me': {
      get: { tags: ['Auth'], summary: 'Get authenticated profile & tenant', security: [{ cookieAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/invitations': {
      get: { tags: ['Invitations'], summary: 'List tenant staff invitations (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Invitations'],
        summary: 'Create staff invite token (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateInvitationRequest' } } } },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/invitations/{id}/revoke': {
      post: {
        tags: ['Invitations'],
        summary: 'Revoke pending invitation (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Revoked' } },
      },
    },
    '/invitations/verify/{token}': {
      get: {
        tags: ['Invitations'],
        summary: 'Preview staff invitation token',
        parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Valid' } },
      },
    },
    '/invitations/accept': {
      post: {
        tags: ['Invitations'],
        summary: 'Accept invitation and register staff account',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AcceptInvitationRequest' } } } },
        responses: { '201': { description: 'Accepted' } },
      },
    },
    '/staff': {
      get: { tags: ['Staff'], summary: 'List tenant team members (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/staff/{id}/status': {
      patch: {
        tags: ['Staff'],
        summary: 'Activate/deactivate staff member (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/customers': {
      get: {
        tags: ['Customers'],
        summary: 'List tenant customers with search, filter, sort, pagination (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
          { name: 'sortBy', in: 'query', schema: { type: 'string', enum: ['businessName', 'creditLimit', 'createdAt'] } },
          { name: 'sortDir', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } },
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
        ],
        responses: { '200': { description: 'Customer list with computed outstandingBalance' } },
      },
      post: {
        tags: ['Customers'],
        summary: 'Create customer (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomerRequest' } } } },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/customers/{id}': {
      get: {
        tags: ['Customers'],
        summary: 'Get customer details, order history, delivery history & credit summary (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Customer details' }, '404': { description: 'Not found' } },
      },
      patch: {
        tags: ['Customers'],
        summary: 'Update customer details & credit limit (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomerRequest' } } } },
        responses: { '200': { description: 'Updated' } },
      },
      delete: {
        tags: ['Customers'],
        summary: 'Delete customer only if no historical orders exist (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Deleted' }, '409': { description: 'Customer has order history — archive instead' } },
      },
    },
    '/customers/{id}/status': {
      patch: {
        tags: ['Customers'],
        summary: 'Activate or archive/deactivate customer (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/products': {
      get: {
        tags: ['Products'],
        summary: 'List products with SKU search, category/status filters, low-stock filter & pagination (Owner)',
        security: [{ cookieAuth: [] }],
        responses: { '200': { description: 'Product catalog' } },
      },
      post: {
        tags: ['Products'],
        summary: 'Create product with optional initialStock movement (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProductRequest' } } } },
        responses: { '201': { description: 'Created' }, '409': { description: 'Duplicate SKU in tenant' } },
      },
    },
    '/products/{id}': {
      get: {
        tags: ['Products'],
        summary: 'Get product details & recent stock movements (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Product details' } },
      },
      patch: {
        tags: ['Products'],
        summary: 'Update product pricing/details/threshold without overwriting stock (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Updated' }, '409': { description: 'Duplicate SKU' } },
      },
      delete: {
        tags: ['Products'],
        summary: 'Delete product only if unused in order items (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Deleted' }, '409': { description: 'Referenced by orders — archive instead' } },
      },
    },
    '/products/{id}/status': {
      patch: {
        tags: ['Products'],
        summary: 'Activate or archive/deactivate product (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/inventory/alerts/low-stock': {
      get: { tags: ['Inventory'], summary: 'List active products below minStockLevel (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Low-stock alerts' } } },
    },
    '/inventory/movements': {
      get: { tags: ['Inventory'], summary: 'List auditable stock movement ledger (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Stock movements' } } },
      post: {
        tags: ['Inventory'],
        summary: 'Atomically record ADD / REDUCE / ADJUST stock movement (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/StockMovementRequest' } } } },
        responses: { '201': { description: 'Movement recorded' }, '400': { description: 'Negative stock prevented' } },
      },
    },
    '/inventory/thresholds/{productId}': {
      patch: {
        tags: ['Inventory'],
        summary: 'Update product minimum stock alert threshold (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'productId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/orders': {
      get: { tags: ['Orders'], summary: 'List orders with search, customer, status & date filters (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Order list' } } },
      post: {
        tags: ['Orders'],
        summary: 'Atomically create unpaid order, snapshots, deduct stock & schedule delivery (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateOrderRequest' } } } },
        responses: { '201': { description: 'Order created' }, '400': { description: 'Validation / stock / credit limit failure' } },
      },
    },
    '/orders/{id}': {
      get: {
        tags: ['Orders'],
        summary: 'Get order details, line snapshots & delivery link (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Order details' } },
      },
    },
    '/orders/{id}/cancel': {
      post: {
        tags: ['Orders'],
        summary: 'Cancel order atomically and restore stock through stock_movements (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CancelOrderRequest' } } } },
        responses: { '200': { description: 'Cancelled & stock restored' }, '409': { description: 'Already cancelled' } },
      },
    },
    '/deliveries': {
      get: { tags: ['Deliveries'], summary: 'List all workspace deliveries (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Delivery list' } } },
    },
    '/deliveries/my': {
      get: { tags: ['Deliveries'], summary: 'List deliveries assigned strictly to authenticated staff member', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Assigned deliveries' } } },
    },
    '/deliveries/{id}': {
      get: {
        tags: ['Deliveries'],
        summary: 'Get delivery detail (Owner any in tenant; Staff assigned-only)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Delivery detail' }, '403': { description: 'Not assigned to this staff member' } },
      },
    },
    '/deliveries/{id}/assign': {
      post: {
        tags: ['Deliveries'],
        summary: 'Assign or reassign active tenant staff to delivery (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AssignDeliveryRequest' } } } },
        responses: { '200': { description: 'Assigned' } },
      },
    },
    '/deliveries/{id}/reschedule': {
      post: {
        tags: ['Deliveries'],
        summary: 'Reschedule FAILED delivery back to SCHEDULED (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RescheduleDeliveryRequest' } } } },
        responses: { '200': { description: 'Rescheduled' } },
      },
    },
    '/deliveries/{id}/status': {
      patch: {
        tags: ['Deliveries'],
        summary: 'Validate & apply delivery state transition (Owner or assigned Staff)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateDeliveryStatusRequest' } } } },
        responses: { '200': { description: 'Updated' }, '400': { description: 'Invalid transition' } },
      },
    },
    '/payments': {
      get: { tags: ['Payments'], summary: 'List tenant payment receipts with filters & allocation status (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Payments list' } } },
      post: {
        tags: ['Payments'],
        summary: 'Atomically record customer payment, ledger entry & order allocations (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RecordPaymentRequest' } } } },
        responses: { '201': { description: 'Payment recorded' }, '400': { description: 'Validation or over-allocation error' }, '409': { description: 'Duplicate submission' } },
      },
    },
    '/payments/{id}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment details, order allocations & refund history (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Payment details' } },
      },
    },
    '/payments/{id}/allocate': {
      post: {
        tags: ['Payments'],
        summary: 'Allocate remaining unallocated customer payment credit to open orders (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AllocatePaymentRequest' } } } },
        responses: { '200': { description: 'Credit allocated' } },
      },
    },
    '/ledger': {
      get: { tags: ['Ledger'], summary: 'List immutable customer ledger entries (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Ledger entries' } } },
    },
    '/ledger/customers/{customerId}/statement': {
      get: {
        tags: ['Ledger'],
        summary: 'Get chronological customer financial statement with running balances (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { '200': { description: 'Customer statement' } },
      },
    },
    '/ledger/customers/{customerId}/adjustments': {
      post: {
        tags: ['Ledger'],
        summary: 'Append immutable credit note, debit adjustment, or reversal entry (Owner)',
        security: [{ cookieAuth: [], csrfHeader: [] }],
        parameters: [{ name: 'customerId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LedgerAdjustmentRequest' } } } },
        responses: { '201': { description: 'Adjustment posted' } },
      },
    },
    '/ledger/reconciliation': {
      get: { tags: ['Ledger'], summary: 'Detect financial discrepancies across orders, allocations & ledger (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Reconciliation report' } } },
    },
    '/analytics/overview': {
      get: { tags: ['Analytics'], summary: 'Dashboard KPIs and 7 financial trend/breakdown chart series (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Analytics payload' } } },
    },
    '/reports/sales': {
      get: { tags: ['Reports'], summary: 'Daily/weekly/monthly sales trend & order payment-status breakdown (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Sales report' } } },
    },
    '/reports/collections': {
      get: { tags: ['Reports'], summary: 'Total net collections & payment method breakdown report (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Collections report' } } },
    },
    '/reports/outstanding': {
      get: { tags: ['Reports'], summary: 'Outstanding receivables & customer-wise due breakdown (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Outstanding balances' } } },
    },
    '/reports/products': {
      get: { tags: ['Reports'], summary: 'Sales volume & value by product (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Product sales' } } },
    },
    '/reports/top-customers': {
      get: { tags: ['Reports'], summary: 'Top customers ranked by wholesale sales value (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Top customers' } } },
    },
    '/reports/reconciliation': {
      get: { tags: ['Reports'], summary: 'Financial integrity & discrepancy detection report (Owner)', security: [{ cookieAuth: [] }], responses: { '200': { description: 'Reconciliation report' } } },
    },
    '/audit-logs': {
      get: {
        tags: ['Audit Logs'],
        summary: 'Filterable, paginated append-only tenant audit logs (Owner)',
        security: [{ cookieAuth: [] }],
        parameters: [
          { name: 'action', in: 'query', schema: { type: 'string' } },
          { name: 'entityType', in: 'query', schema: { type: 'string' } },
          { name: 'userId', in: 'query', schema: { type: 'string', format: 'uuid' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'dateFrom', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'dateTo', in: 'query', schema: { type: 'string', format: 'date-time' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } },
        ],
        responses: { '200': { description: 'Audit log list' } },
      },
    },
  },
} as const;
