# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

## Authentication API

The login and signup screens use the Express API in `server/`, backed by PostgreSQL.

1. Copy the example environment files and set a private JWT secret:

   ```bash
   cp -n .env.example .env
   cp -n server/.env.example server/.env
   ```

2. In `server/.env`, replace `JWT_SECRET` with a random value of at least 32 characters. The example database password is for local development only.
3. Set `DATABASE_URL` in `server/.env` to the PostgreSQL database. For the local PostgreSQL role and database used in development, use host `127.0.0.1`, port `5432`, database `gocofa_dev`, and user `gocofa_app`.

4. Install dependencies and apply migrations:

   ```bash
   cd server
   npm install
   npm run migrate
   ```

5. Run the API locally:

   ```bash
   npm run dev
   ```

To run the Node API in Docker while keeping PostgreSQL on your Mac:

```bash
cd server
docker compose up --build -d
docker compose ps
```

Compose sets `DATABASE_HOST_OVERRIDE=host.docker.internal` for the container, while local development continues using the `DATABASE_URL` host. Your PostgreSQL server must accept TCP connections from Docker Desktop and its `pg_hba.conf` must allow the Docker connection with password authentication. Do not add a `trust` rule for Docker connections.

6. In a separate terminal, start Expo from the project root:

   ```bash
   npx expo start
   ```

`EXPO_PUBLIC_API_URL` defaults to `http://localhost:3001` for the iOS simulator. `app.json` allows local networking for the simulator's HTTP API connection; rebuild the iOS development app after changing this native setting. For a physical device, set the API URL to the development computer's LAN address. The API accepts Sierra Leone phone numbers in `+232` format.

Run API validation tests with `cd server && npm test`.

### Role permissions

Migration `004_create_permissions` seeds CRUD permissions for `users`, `agents`, and `field_officers`. The `admin` role receives the full seeded permission set; other roles start with no permissions.

After creating a user account, promote the chosen first administrator directly in PostgreSQL:

```sql
UPDATE users
SET role_id = (SELECT id FROM roles WHERE name = 'admin')
WHERE email = LOWER('admin@example.com')
RETURNING id;
```

Confirm exactly one account was updated. Admin-only endpoints accept a bearer token:

- `GET /api/admin/analytics` returns account totals by role and monthly registrations for the last six months. The admin dashboard visualizes these live metrics.
- `GET /api/admin/users` lists user, agent, and field officer accounts; `?role=user|agent|field_officer` filters by role.
- `POST /api/admin/users` creates an account with a full name, exactly one email or phone number, password, and user/agent/field-officer role. Admin accounts cannot be created through this form.
- `PUT /api/admin/users/:userId/role` assigns a user, agent, or field officer role. Administrator accounts cannot be reassigned.
- Migration `005_add_module_permissions` adds CRUD permission keys for every sidebar module. The User Management and Roles screen supports searchable account directories, account creation, individual role assignment, and module/data permission editing for each non-admin role.
- `GET /api/auth/me` includes the signed-in user's role permission keys. Non-admin users see only sidebar modules whose `module_<module_id>:read` permission is assigned to their role; direct module routes check the same permission.
- Standalone Field Officer Management and Buying Agent Management shortcuts are hidden from the sidebar; their directory records and APIs remain available through User Management and Roles.
- `GET /api/farmers/provinces` and `GET /api/farmers/provinces/:provinceId/chiefdoms` provide province-scoped registration lookups. `GET /api/farmers` lists records, and `POST /api/farmers` creates a farmer with the selected province/chiefdom, contact details, community, cooperative, and Cloudinary profile photo. These endpoints require `module_farmer_management:read` or `module_farmer_management:create`; administrators have full access.
- Farmer Management defaults to Eastern Province and loads chiefdoms when the province changes. Registration has a branded review step before submission. Chiefdom labels are seeded from geoBoundaries Sierra Leone ADM3 boundaries (2016, CC BY 4.0), mapped to provinces using district boundaries; see [geoBoundaries](https://www.geoboundaries.org/) for source data.
- The dashboard also includes Farm and GPS Mapping, Cocoa Purchasing, Inventory Management, Product Management, Market Place, Customer Management, Order Management, Report and Analytics, and Notifications & Audit Logs. These business modules remain placeholders until their data and workflows are implemented.
- `GET /api/admin/permissions` lists available permission keys.
- `GET /api/admin/roles` lists roles and their assigned permission keys.
- `PUT /api/admin/roles/:roleName/permissions` replaces a role's permissions, for example `{"permissions":["agents:read","field_officers:update"]}`.

The `admin` role cannot be modified through the API and retains full access. Agents, field officers, and users have no CRUD permissions until an administrator assigns them.

### Cloudinary image uploads

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `server/.env`. Keep these values on the server; never add the API secret to an `EXPO_PUBLIC_` variable. Users with `module_farmer_management:create` permission upload photos through `POST /api/media/upload`; the API signs and forwards each image to the `gocofa/farmers` Cloudinary folder (up to 10 MB), so mobile clients do not need direct Cloudinary network access. The registration screen supports camera capture and photo-library selection and stores the returned secure URL and public ID with each farmer. `POST /api/media/signature` remains available for authorized direct-upload clients.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **src/app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **example** directory and create a blank **src/app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
