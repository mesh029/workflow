import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const bodySchema = z.object({
  companyName: z.string().min(2).max(128),
});

function norm(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export async function POST(request: Request) {
  try {
    const body = bodySchema.parse(await request.json());
    const key = `${norm(body.companyName)}_${Date.now().toString().slice(-6)}`;

    const location = await prisma.orgLocation.create({
      data: { name: `${body.companyName} HQ ${Date.now()}` },
      select: { id: true, name: true },
    });

    const resourceTypes = await Promise.all(
      [
        `${key}_leave_hrh`,
        `${key}_leave_temp`,
        `${key}_timesheet_hrh`,
        `${key}_timesheet_temp`,
      ].map((name) =>
        prisma.resourceType.create({
          data: { name, description: `Scenario resource type for ${body.companyName}` },
          select: { id: true, name: true },
        }),
      ),
    );

    const roleNames = [
      // Leave HRH: 5
      `${key}_leave_hrh_step1_hr_lead`,
      `${key}_leave_hrh_step2_hr_manager`,
      `${key}_leave_hrh_step3_ops_manager`,
      `${key}_leave_hrh_step4_finance_controller`,
      `${key}_leave_hrh_step5_finance_director`,
      // Leave TEMP: 6
      `${key}_leave_temp_step1_line_supervisor`,
      `${key}_leave_temp_step2_temp_coordinator`,
      `${key}_leave_temp_step3_hr_bp`,
      `${key}_leave_temp_step4_payroll_manager`,
      `${key}_leave_temp_step5_finance_controller`,
      `${key}_leave_temp_step6_finance_director`,
      // Timesheet HRH: 4
      `${key}_timesheet_hrh_step1_hr_pay_review`,
      `${key}_timesheet_hrh_step2_project_manager`,
      `${key}_timesheet_hrh_step3_payroll_manager`,
      `${key}_timesheet_hrh_step4_finance_manager`,
      // Timesheet TEMP: 5
      `${key}_timesheet_temp_step1_temp_supervisor`,
      `${key}_timesheet_temp_step2_hr_pay_review`,
      `${key}_timesheet_temp_step3_project_manager`,
      `${key}_timesheet_temp_step4_payroll_manager`,
      `${key}_timesheet_temp_step5_finance_manager`,
    ];

    const roles = await Promise.all(
      roleNames.map((name) =>
        prisma.approvalRole.create({
          data: { name },
          select: { id: true, name: true },
        }),
      ),
    );

    const roleByName = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    const makeApprover = async (name: string, employeeType: string, roleName: string) =>
      prisma.approverActor.create({
        data: {
          name,
          company: body.companyName,
          employeeType,
          roleId: roleByName[roleName]!,
          locationId: location.id,
        },
        select: { id: true, name: true, employeeType: true, roleId: true },
      });

    const approvers = {
      leaveHrh: [
        await makeApprover(`${body.companyName} HR Lead`, "HRH", `${key}_leave_hrh_step1_hr_lead`),
        await makeApprover(`${body.companyName} HR Manager`, "HRH", `${key}_leave_hrh_step2_hr_manager`),
        await makeApprover(`${body.companyName} Ops Manager`, "HRH", `${key}_leave_hrh_step3_ops_manager`),
        await makeApprover(`${body.companyName} Finance Controller`, "HRH", `${key}_leave_hrh_step4_finance_controller`),
        await makeApprover(`${body.companyName} Finance Director`, "HRH", `${key}_leave_hrh_step5_finance_director`),
      ],
      leaveTemp: [
        await makeApprover(`${body.companyName} Temp Supervisor`, "TEMP", `${key}_leave_temp_step1_line_supervisor`),
        await makeApprover(`${body.companyName} Temp Coordinator`, "TEMP", `${key}_leave_temp_step2_temp_coordinator`),
        await makeApprover(`${body.companyName} HR BP`, "TEMP", `${key}_leave_temp_step3_hr_bp`),
        await makeApprover(`${body.companyName} Payroll Manager`, "TEMP", `${key}_leave_temp_step4_payroll_manager`),
        await makeApprover(`${body.companyName} Finance Controller`, "TEMP", `${key}_leave_temp_step5_finance_controller`),
        await makeApprover(`${body.companyName} Finance Director`, "TEMP", `${key}_leave_temp_step6_finance_director`),
      ],
      timesheetHrh: [
        await makeApprover(`${body.companyName} HR Pay Review`, "HRH", `${key}_timesheet_hrh_step1_hr_pay_review`),
        await makeApprover(`${body.companyName} Project Manager`, "HRH", `${key}_timesheet_hrh_step2_project_manager`),
        await makeApprover(`${body.companyName} Payroll Manager`, "HRH", `${key}_timesheet_hrh_step3_payroll_manager`),
        await makeApprover(`${body.companyName} Finance Manager`, "HRH", `${key}_timesheet_hrh_step4_finance_manager`),
      ],
      timesheetTemp: [
        await makeApprover(`${body.companyName} Temp Supervisor`, "TEMP", `${key}_timesheet_temp_step1_temp_supervisor`),
        await makeApprover(`${body.companyName} HR Pay Review`, "TEMP", `${key}_timesheet_temp_step2_hr_pay_review`),
        await makeApprover(`${body.companyName} Project Manager`, "TEMP", `${key}_timesheet_temp_step3_project_manager`),
        await makeApprover(`${body.companyName} Payroll Manager`, "TEMP", `${key}_timesheet_temp_step4_payroll_manager`),
        await makeApprover(`${body.companyName} Finance Manager`, "TEMP", `${key}_timesheet_temp_step5_finance_manager`),
      ],
    };

    const linkManagers = async (actors: { id: string }[]) => {
      await Promise.all(
        actors.slice(0, -1).map((actor, idx) =>
          prisma.approverActor.update({
            where: { id: actor.id },
            data: { managerId: actors[idx + 1]?.id },
          }),
        ),
      );
    };
    await Promise.all([
      linkManagers(approvers.leaveHrh),
      linkManagers(approvers.leaveTemp),
      linkManagers(approvers.timesheetHrh),
      linkManagers(approvers.timesheetTemp),
    ]);

    const pid = () => crypto.randomUUID();

    const createTemplate = async (
      resourceType: string,
      roleNamesForSteps: string[],
      timesheetFirstStep = false,
    ) => {
      const existing = await prisma.workflowTemplate.findFirst({
        where: { resourceType, locationId: location.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const version = (existing?.version ?? 0) + 1;

      return prisma.workflowTemplate.create({
        data: {
          resourceType,
          locationId: location.id,
          version,
          status: "ACTIVE",
          steps: {
            create: roleNamesForSteps.map((roleName, idx) => ({
              stepOrder: idx + 1,
              requiredPermissionId: pid(),
              strategy: "ROLE",
              requiredRoles: [roleByName[roleName]!],
              locationScope: "ALL",
              allowDecline: true,
              allowAdjust: false,
              outputSchema:
                timesheetFirstStep && idx === 0
                  ? {
                      fields: {
                        actual_pay: { type: "number", required: true },
                        defaulted_pay: { type: "number", required: true },
                        hr_comment: { type: "string", required: true },
                      },
                    }
                  : undefined,
              routingRules: undefined,
            })),
          },
        },
        select: { id: true, resourceType: true, version: true },
      });
    };

    const templates = {
      leaveHrh: await createTemplate(`${key}_leave_hrh`, [
        `${key}_leave_hrh_step1_hr_lead`,
        `${key}_leave_hrh_step2_hr_manager`,
        `${key}_leave_hrh_step3_ops_manager`,
        `${key}_leave_hrh_step4_finance_controller`,
        `${key}_leave_hrh_step5_finance_director`,
      ]),
      leaveTemp: await createTemplate(`${key}_leave_temp`, [
        `${key}_leave_temp_step1_line_supervisor`,
        `${key}_leave_temp_step2_temp_coordinator`,
        `${key}_leave_temp_step3_hr_bp`,
        `${key}_leave_temp_step4_payroll_manager`,
        `${key}_leave_temp_step5_finance_controller`,
        `${key}_leave_temp_step6_finance_director`,
      ]),
      timesheetHrh: await createTemplate(
        `${key}_timesheet_hrh`,
        [
          `${key}_timesheet_hrh_step1_hr_pay_review`,
          `${key}_timesheet_hrh_step2_project_manager`,
          `${key}_timesheet_hrh_step3_payroll_manager`,
          `${key}_timesheet_hrh_step4_finance_manager`,
        ],
        true,
      ),
      timesheetTemp: await createTemplate(
        `${key}_timesheet_temp`,
        [
          `${key}_timesheet_temp_step1_temp_supervisor`,
          `${key}_timesheet_temp_step2_hr_pay_review`,
          `${key}_timesheet_temp_step3_project_manager`,
          `${key}_timesheet_temp_step4_payroll_manager`,
          `${key}_timesheet_temp_step5_finance_manager`,
        ],
        true,
      ),
    };

    return NextResponse.json(
      {
        company: body.companyName,
        location,
        resourceTypes,
        roles,
        approvers,
        templates,
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: "BOOTSTRAP_FAILED",
        message: String((error as Error)?.message ?? error),
      },
      { status: 400 },
    );
  }
}

