import { STAFF_ROLES } from '../lib/roles.js'

/** Pages of the panel, for every staff role. Everyone else signed in gets
 * /me, where they can still manage their own account. */
const admin = { roles: [...STAFF_ROLES] }

/** @type {import('vue-router').RouteRecordRaw[]} */
const routes = [
  {
    path: '/',
    component: () => import('../layouts/AdminLayout.vue'),
    meta: admin,
    children: [
      {
        path: '',
        name: 'overview',
        component: () => import('../pages/OverviewPage.vue'),
        meta: { ...admin, title: 'Overview' },
      },
      {
        path: 'users',
        name: 'users',
        component: () => import('../pages/UsersPage.vue'),
        meta: { ...admin, title: 'Users' },
        children: [
          {
            path: ':id',
            name: 'user',
            component: () => import('../components/UserPanel.vue'),
            meta: { ...admin, title: 'Users' },
          },
        ],
      },
      {
        path: 'audit',
        name: 'audit',
        component: () => import('../pages/AuditPage.vue'),
        meta: { ...admin, title: 'Audit log' },
      },
      {
        path: 'access-review',
        name: 'access-review',
        component: () => import('../pages/AccessReviewPage.vue'),
        meta: { ...admin, title: 'Access review' },
      },
      {
        path: 'health',
        name: 'health',
        component: () => import('../pages/HealthPage.vue'),
        meta: { ...admin, title: 'Health' },
      },
      {
        path: 'account',
        name: 'account',
        component: () => import('../pages/AccountPage.vue'),
        meta: { ...admin, title: 'Your account' },
      },
    ],
  },
  {
    path: '/',
    component: () => import('../layouts/AuthLayout.vue'),
    children: [
      {
        path: 'sign-in',
        name: 'sign-in',
        component: () => import('../pages/SignInPage.vue'),
        meta: { title: 'Sign in' },
      },
      {
        path: 'verify',
        name: 'verify',
        component: () => import('../pages/VerifyPage.vue'),
        meta: { requiresAuth: true, title: 'Use your passkey' },
      },
      {
        path: 'me',
        name: 'me',
        component: () => import('../pages/MyAccountPage.vue'),
        meta: { requiresAuth: true, title: 'Your account' },
      },
      {
        path: ':catchAll(.*)*',
        component: () => import('../pages/NotFoundPage.vue'),
        meta: { title: 'Not found' },
      },
    ],
  },
]

export default routes
