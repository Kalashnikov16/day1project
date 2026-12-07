require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const { PrismaMariaDb } = require("@prisma/adapter-mariadb");
const mariadb = require("mariadb");
const bcrypt = require("bcrypt");

const pool = mariadb.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "day1project",
  connectionLimit: 2,
});

const adapter = new PrismaMariaDb(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("Seeding permissions and Super Admin...");

  // 1. Seed ONLY permissions (add new feature permissions here as you build them)
  const permissionsData = [
    { name: "users:read_self" },
    { name: "users:list_directory" },
    { name: "users:read_any" },
    { name: "requests:manage" },
    { name: "products:read" },
    { name: "products:create" },
    { name: "products:update_own" },
    { name: "products:delete_own" },
    { name: "products:update_any" },
    { name: "products:delete_any" },
    { name: "roles:manage" },
  ];

  for (const p of permissionsData) {
    await prisma.permission.upsert({
      where: { name: p.name },
      update: {},
      create: { name: p.name },
    });
  }

  const allPermissions = await prisma.permission.findMany();
  const permIdByName = Object.fromEntries(
    allPermissions.map((p) => [p.name, p.id]),
  );

  // 2. Ensure SuperAdmin role exists and has all permissions
  const superAdminRole = await prisma.role.upsert({
    where: { name: "SuperAdmin" },
    update: {},
    create: { name: "SuperAdmin" },
  });

  for (const perm of allPermissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: superAdminRole.id,
          permissionId: perm.id,
        },
      },
      update: {},
      create: {
        roleId: superAdminRole.id,
        permissionId: perm.id,
      },
    });
  }

  // Ensure base User role exists with minimal starter permissions
  const baseUserRole = await prisma.role.upsert({
    where: { name: "User" },
    update: {},
    create: { name: "User" },
  });

  for (const permName of [
    "users:read_self",
    "users:list_directory",
    "products:read",
  ]) {
    if (permIdByName[permName]) {
      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: baseUserRole.id,
            permissionId: permIdByName[permName],
          },
        },
        update: {},
        create: {
          roleId: baseUserRole.id,
          permissionId: permIdByName[permName],
        },
      });
    }
  }

  // 3. Seed Super Admin user (change credentials or set via .env)
  const superAdminEmail =
    process.env.SUPER_ADMIN_EMAIL || "superadmin@example.com";
  const superAdminPassword =
    process.env.SUPER_ADMIN_PASSWORD || "SuperAdmin@123";
  const hashedPassword = await bcrypt.hash(superAdminPassword, 10);

  const superAdminUser = await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: { isVerified: true },
    create: {
      name: "Super Admin",
      email: superAdminEmail,
      password: hashedPassword,
      isVerified: true,
    },
  });

  await prisma.userRole.upsert({
    where: {
      userId_roleId: {
        userId: superAdminUser.id,
        roleId: superAdminRole.id,
      },
    },
    update: {},
    create: {
      userId: superAdminUser.id,
      roleId: superAdminRole.id,
    },
  });

  console.log(`Seed complete. Super Admin: ${superAdminEmail}`);
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
