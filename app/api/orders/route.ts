import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/lib/db";
import User from "@/models/User";
import Order from "@/models/Order";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email");
    const id = searchParams.get("id");
    const all = searchParams.get("all");

    await connectDB();

    if (id) {
      const order = await Order.findById(id);
      if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
      return NextResponse.json(order);
    }

    // Admin can fetch orders with pagination and filtering
    if (all === "true" && email) {
      const user = await User.findOne({ email });
      if (user && user.isAdmin) {
        const page = parseInt(searchParams.get("page") || "1", 10);
        const limit = parseInt(searchParams.get("limit") || "20", 10);
        const tab = searchParams.get("tab") || "orders";
        const search = searchParams.get("search") || "";
        const month = searchParams.get("month") || "";
        const printStatus = searchParams.get("printStatus"); // 'new' | 'printed' | 'all'

        let query: any = {};

        if (month) {
          const [yearStr, monthStr] = month.split("-");
          const year = parseInt(yearStr, 10);
          const m = parseInt(monthStr, 10);
          const startDate = new Date(year, m - 1, 1);
          const endDate = new Date(year, m, 1);
          query.createdAt = { $gte: startDate, $lt: endDate };
        }

        // Filter based on active tab
        if (tab === 'cancelled-orders') {
          query.status = { $in: ['Cancelled', 'cancelled'] };
        } else if (tab === 'abandoned-orders') {
          query.paymentMethod = 'Prepaid';
          query.status = { $in: ['pending', 'failed'] };
        } else if (tab === 'orders' || tab === 'printed-orders' || tab === 'new-orders' || tab === 'shipped-orders') {
          // Normal active orders (not cancelled, not abandoned prepaid)
          query.$and = [
            { status: { $nin: ['Cancelled', 'cancelled'] } },
            {
              $or: [
                { paymentMethod: { $ne: 'Prepaid' } },
                { status: { $nin: ['pending', 'failed'] } }
              ]
            }
          ];

          const effectivePrintStatus = printStatus || (tab === 'printed-orders' ? 'printed' : tab === 'new-orders' ? 'new' : tab === 'shipped-orders' ? 'shipped' : null);

          if (effectivePrintStatus === 'new') {
            query.$and.push({ isPrinted: { $ne: true } });
          } else if (effectivePrintStatus === 'printed') {
            query.$and.push({
              isPrinted: true,
              status: { $nin: ['shipping', 'Shipping'] },
              $or: [
                { trackingId: { $exists: false } },
                { trackingId: "" },
                { trackingId: null }
              ]
            });
          } else if (effectivePrintStatus === 'shipped') {
            query.$and.push({
              $or: [
                { status: { $in: ['shipping', 'Shipping'] } },
                { trackingId: { $exists: true, $ne: "" } }
              ]
            });
          }
        }

        // Apply search globally over multiple fields
        if (search) {
          const searchRegex = new RegExp(search, 'i');
          const searchQueries: any[] = [
            { 'shippingAddress.name': searchRegex },
            { userEmail: searchRegex },
            { 'shippingAddress.phone': searchRegex },
            { productName: searchRegex },
            { razorpayOrderId: searchRegex },
          ];

          // If the search term is a valid ObjectId, allow exact searching by _id
          if (/^[0-9a-fA-F]{24}$/.test(search)) {
            searchQueries.push({ _id: search });
          } else {
            // Allow partial matching on the _id string
            searchQueries.push({
              $expr: {
                $regexMatch: {
                  input: { $toString: "$_id" },
                  regex: search,
                  options: "i"
                }
              }
            });
          }

          if (query.$and) {
            query.$and.push({ $or: searchQueries });
          } else {
            query.$or = searchQueries;
          }
        }

        const countsBaseQuery: any = {
          $and: [
            { status: { $nin: ['Cancelled', 'cancelled'] } },
            {
              $or: [
                { paymentMethod: { $ne: 'Prepaid' } },
                { status: { $nin: ['pending', 'failed'] } }
              ]
            }
          ]
        };

        if (month) {
          const [yearStr, monthStr] = month.split("-");
          const year = parseInt(yearStr, 10);
          const m = parseInt(monthStr, 10);
          const startDate = new Date(year, m - 1, 1);
          const endDate = new Date(year, m, 1);
          countsBaseQuery.createdAt = { $gte: startDate, $lt: endDate };
        }

        const [total, orders, newOrdersCount, printedOrdersCount, shippedOrdersCount] = await Promise.all([
          Order.countDocuments(query),
          Order.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit),
          Order.countDocuments({ ...countsBaseQuery, isPrinted: { $ne: true } }),
          Order.countDocuments({
            ...countsBaseQuery,
            isPrinted: true,
            status: { $nin: ['shipping', 'Shipping'] },
            $or: [
              { trackingId: { $exists: false } },
              { trackingId: "" },
              { trackingId: null }
            ]
          }),
          Order.countDocuments({
            ...countsBaseQuery,
            $or: [
              { status: { $in: ['shipping', 'Shipping'] } },
              { trackingId: { $exists: true, $ne: "" } }
            ]
          }),
        ]);

        return NextResponse.json({
          orders,
          total,
          page,
          totalPages: Math.ceil(total / limit) || 1,
          newOrdersCount,
          printedOrdersCount,
          shippedOrdersCount
        });
      }
    }

    const mobile = searchParams.get("mobile");

    if (!email && !mobile) {
      return NextResponse.json({ error: "Email or Mobile is required" }, { status: 400 });
    }

    const query: any = {};
    if (email) query.userEmail = email;
    if (mobile) query.userMobile = mobile;

    // Use $or to find orders matching either if both are provided somehow
    const filter = (email && mobile) ? { $or: [{ userEmail: email }, { userMobile: mobile }] } : query;
    const orders = await Order.find(filter).sort({ createdAt: -1 });

    return NextResponse.json(orders);
  } catch (error: any) {
    console.error("Error fetching orders:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const data = await request.json();

    await connectDB();

    let userId = null;
    if (data.user && data.user.email) {
      const user = await User.findOne({ email: data.user.email });
      if (user) userId = user._id;
    }

    const order = await Order.create({
      userId,
      userEmail: data.user?.email,
      userMobile: data.user?.mobile || data.shippingAddress?.phone,
      userName: data.user?.username || data.shippingAddress?.name,
      items: data.items || [],
      productId: data.productId,
      productName: data.productName,
      productImage: data.productImage,
      amount: data.amount,
      quantity: data.quantity,
      status: data.status || "pending",
      paymentMethod: "COD",
      shippingAddress: data.shippingAddress,
      notes: data.notes
    });

    return NextResponse.json({ message: "Order created successfully", order }, { status: 201 });
  } catch (error: any) {
    console.error("Error creating order:", error);
    return NextResponse.json(
      { error: error.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { orderId, status, trackingId, adminEmail, customerCancel, customerEmail, customerMobile } = await request.json();

    if (!orderId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    await connectDB();

    if (customerCancel) {
      const order = await Order.findById(orderId);
      if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

      const isOwner = (customerEmail && order.userEmail === customerEmail) ||
        (customerMobile && order.userMobile === customerMobile) ||
        (customerMobile && order.shippingAddress?.phone === customerMobile);

      if (!isOwner) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });

      const currentStatus = order.status.toLowerCase();
      if (['pending', 'paid'].includes(currentStatus)) {
        order.status = "cancelled";
        await order.save();
        return NextResponse.json({ message: "Order cancelled successfully", order });
      } else {
        return NextResponse.json({ error: "Order cannot be cancelled at this stage" }, { status: 400 });
      }
    }

    if (!adminEmail) {
      return NextResponse.json({ error: "Missing admin email" }, { status: 400 });
    }

    // Verify admin
    const user = await User.findOne({ email: adminEmail });
    if (!user || !user.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const updateData: any = {};
    if (status !== undefined) updateData.status = status.toLowerCase();
    if (trackingId !== undefined) updateData.trackingId = trackingId;

    const order = await Order.findByIdAndUpdate(orderId, updateData, { new: true });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Order status updated", order });
  } catch (error: any) {
    console.error("Error updating order:", error);
    return NextResponse.json(
      { error: error.message || "Something went wrong" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const adminEmail = searchParams.get("adminEmail");

    if (!id || !adminEmail) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    await connectDB();

    const user = await User.findOne({ email: adminEmail });
    if (!user || !user.isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const deletedOrder = await Order.findByIdAndDelete(id);

    if (!deletedOrder) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Order deleted successfully" }, { status: 200 });
  } catch (error: any) {
    console.error("Error deleting order:", error);
    return NextResponse.json(
      { error: error.message || "Something went wrong" },
      { status: 500 }
    );
  }
}
