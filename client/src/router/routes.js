/** Pages of the panel. `roles: ['admin']` sends everyone else to sign in or to /no-access. */
const admin = { roles: ['admin'] }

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
        path: 'no-access',
        name: 'no-access',
        component: () => import('../pages/NoAccessPage.vue'),
        meta: { title: 'No access' },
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
