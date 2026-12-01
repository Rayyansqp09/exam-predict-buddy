import { createFileRoute } from "@tanstack/react-router";
import { isAdminRequest } from "@/lib/admin-auth.server";
import { supabaseAdmin } from "@/lib/supabase.server";

type PurchaseRow = {
  id: number;
  resource_slug: string | null;
  resource_title: string | null;
  resource_type: string | null;

  subject_id: string | null;
  subject_name: string | null;

  course: string;
  semester: number;
  original_price: number | null;
  discount_price: number | null;
  paid_amount: number;
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  payment_status: string;
  created_at: string;
  paid_at: string | null;
};

export const Route = createFileRoute("/api/admin/dashboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          if (!isAdminRequest(request)) {
            return Response.json(
              { success: false, message: "Unauthorized" },
              { status: 401 },
            );
          }

          const { data, error } = await supabaseAdmin
            .from("purchases")
            .select(
              "id,resource_slug,resource_title,resource_type,subject_id,subject_name,course,semester,original_price,discount_price,paid_amount,razorpay_order_id,razorpay_payment_id,payment_status,created_at,paid_at",
            )
            .order("created_at", { ascending: false });

          if (error) {
            return Response.json(
              { success: false, message: error.message },
              { status: 500 },
            );
          }

          const { data: freeResources, error: freeResourcesError } =
            await supabaseAdmin
              .from("resources")
              .select("course,semester,download_count")
              .eq("access_type", "free")
              .eq("is_published", true);

          if (freeResourcesError) {
            throw new Error(freeResourcesError.message);
          }

          const purchases = (data as PurchaseRow[] | null) ?? [];

          const paidPurchases = purchases.filter(
            (item) => item.payment_status === "paid",
          );

          const pendingCount = purchases.filter(
            (item) => item.payment_status === "pending",
          ).length;

          const paidCount = paidPurchases.length;

          const totalFreeDownloads = (freeResources ?? []).reduce(
            (total, resource) => total + (Number(resource.download_count) || 0),
            0,
          );

          const totalPurchases = paidCount + totalFreeDownloads;

          const totalRevenue = paidPurchases.reduce(
            (total, item) => total + Number(item.paid_amount || 0),
            0,
          );

          const averageOrderValue =
            paidCount > 0 ? totalRevenue / paidCount : 0;

          const byCourseMap = new Map<
            string,
            { course: string; paidCount: number; freeDownloads: number; revenue: number }
          >();

          const bySemesterMap = new Map<
            number,
            { semester: number; paidCount: number; freeDownloads: number; revenue: number }
          >();

          const byResourceTypeMap = new Map<
            string,
            {
              resourceType: string;
              count: number;
              revenue: number;
            }
          >();

          const topResourcesMap = new Map<
            string,
            {
              resourceSlug: string;
              resourceTitle: string;
              resourceType: string;
              course: string;
              semester: number;
              count: number;
              revenue: number;
            }
          >();

          // Aggregate successful paid orders.
          for (const item of paidPurchases) {
            const course = item.course || "Unknown";
            const semester = Number(item.semester) || 0;
            const amount = Number(item.paid_amount) || 0;

            const resourceType = item.resource_type || "UNKNOWN";

            const resourceTypeEntry = byResourceTypeMap.get(resourceType) ?? {
              resourceType,
              count: 0,
              revenue: 0,
            };

            resourceTypeEntry.count += 1;
            resourceTypeEntry.revenue += amount;

            byResourceTypeMap.set(resourceType, resourceTypeEntry);

            const resourceSlug = item.resource_slug || `purchase-${item.id}`;

            const topResourceEntry = topResourcesMap.get(resourceSlug) ?? {
              resourceSlug,
              resourceTitle: item.resource_title ?? item.subject_name ?? "Untitled",
              resourceType: item.resource_type ?? "UNKNOWN",
              course,
              semester,
              count: 0,
              revenue: 0,
            };

            topResourceEntry.count += 1;
            topResourceEntry.revenue += amount;

            topResourcesMap.set(resourceSlug, topResourceEntry);

            const courseEntry = byCourseMap.get(course) ?? {
              course,
              paidCount: 0,
              freeDownloads: 0,
              revenue: 0,
            };

            courseEntry.paidCount += 1;
            courseEntry.revenue += amount;
            byCourseMap.set(course, courseEntry);

            const semesterEntry = bySemesterMap.get(semester) ?? {
              semester,
              paidCount: 0,
              freeDownloads: 0,
              revenue: 0,
            };

            semesterEntry.paidCount += 1;
            semesterEntry.revenue += amount;
            bySemesterMap.set(semester, semesterEntry);
          }

          // Aggregate free downloads.
          for (const resource of freeResources ?? []) {
            const course = resource.course || "Unknown";
            const semester = Number(resource.semester) || 0;
            const downloads = Number(resource.download_count) || 0;

            const courseEntry = byCourseMap.get(course) ?? {
              course,
              paidCount: 0,
              freeDownloads: 0,
              revenue: 0,
            };

            courseEntry.freeDownloads += downloads;
            byCourseMap.set(course, courseEntry);

            const semesterEntry = bySemesterMap.get(semester) ?? {
              semester,
              paidCount: 0,
              freeDownloads: 0,
              revenue: 0,
            };

            semesterEntry.freeDownloads += downloads;
            bySemesterMap.set(semester, semesterEntry);
          }

          const byCourse = Array.from(byCourseMap.values())
            .map((item) => ({
              ...item,
              totalCount: item.paidCount + item.freeDownloads,
            }))
            .sort((a, b) => b.totalCount - a.totalCount);

          const bySemester = Array.from(bySemesterMap.values())
            .map((item) => ({
              ...item,
              totalCount: item.paidCount + item.freeDownloads,
            }))
            .sort((a, b) => a.semester - b.semester);

          const byResourceType = Array.from(byResourceTypeMap.values()).sort(
            (a, b) => b.count - a.count,
          );

          const topResources = Array.from(topResourcesMap.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 10);

          const recentPurchases = purchases.slice(0, 20).map((item) => ({
            id: item.id,
            resourceSlug: item.resource_slug,
            resourceTitle: item.resource_title ?? item.subject_name ?? "Untitled",
            resourceType: item.resource_type ?? "UNKNOWN",

            subjectId: item.subject_id,
            subjectName: item.subject_name,

            course: item.course,
            semester: item.semester,
            originalPrice: item.original_price,
            discountPrice: item.discount_price,
            paidAmount: item.paid_amount,
            paymentStatus: item.payment_status,
            createdAt: item.created_at,
            paidAt: item.paid_at,
            razorpayPaymentId: item.razorpay_payment_id,
          }));

          return Response.json({
            success: true,
            summary: {
              totalPurchases,
              paidCount,
              freeDownloads: totalFreeDownloads,
              pendingCount,
              totalRevenue,
              averageOrderValue:
                paidCount > 0 ? Math.round(totalRevenue / paidCount) : 0,
            },
            byCourse,
            bySemester,
            byResourceType,
            topResources,
            recentPurchases,
          });
        } catch (error) {
          console.error(error);
          return Response.json(
            {
              success: false,
              message:
                error instanceof Error
                  ? error.message
                  : "Failed to load dashboard",
            },
            { status: 500 },
          );
        }
      },
    },
  },
});