"use client"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { ShoppingCart, User, MapPin, MessageCircle, CreditCard, Loader2, ShoppingBag, X } from "lucide-react"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Script from "next/script"
import { toast } from "sonner"
import { useCart } from "@/context/CartContext"

interface PurchaseFormProps {
  product?: {
    id: number
    name: string
    price: string
    image: string
    variantSize?: string
  }
  items?: Array<{
    id: string
    productId: number
    name: string
    variantSize?: string
    price: number
    image: string
    quantity: number
  }>
  quantity?: number
  initialCashOnDelivery?: boolean
  onClose?: () => void
  onSuccess?: () => void
}

export default function PurchaseForm({ product, items, quantity = 1, initialCashOnDelivery, onClose, onSuccess }: PurchaseFormProps) {
  const router = useRouter();
  const { clearCart } = useCart();
  const isCart = Boolean(items && items.length > 0);
  const effectiveQuantity = isCart
    ? items!.reduce((acc, i) => acc + i.quantity, 0)
    : quantity;
  const effectiveBasePrice = isCart
    ? items!.reduce((acc, i) => acc + i.price * i.quantity, 0)
    : Number.parseFloat(String(product?.price || 0).replace(/[^\d.]/g, "")) * quantity;
  const formatItemString = (name: string, variant?: string, qty?: number) => {
    const sizePart = variant && variant !== "Standard" ? ` (${variant})` : "";
    const qtyPart = qty && qty > 0 ? ` x${qty}` : "";
    return `${name}${sizePart}${qtyPart}`;
  };

  const effectiveProductName = isCart
    ? items!.map(i => formatItemString(i.name, i.variantSize, i.quantity)).join(", ")
    : formatItemString(product?.name || "Product", product?.variantSize, quantity);
  const effectiveProductImage = isCart
    ? (items![0]?.image || "/placeholder.svg")
    : (product?.image || "/placeholder.svg");
  const effectiveProductId = isCart
    ? (items![0]?.productId || 0)
    : (product?.id || 0);

  const storageKey = isCart ? "purchaseFormData_cart" : `purchaseFormData_${product?.id || 'single'}`;

  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    address: "",
    place: "",
    post: "",
    district: "",
    landmark: "",
    pincode: "",
    notes: "",
    isPrepaid: true, // Default to prepaid
  })
  const [postOffices, setPostOffices] = useState<string[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null)

  // Auto-fill logged in user info
  useEffect(() => {
    try {
      const savedUserStr = localStorage.getItem("user");
      if (savedUserStr) {
        const savedUser = JSON.parse(savedUserStr);
        if (savedUser) {
          setFormData(prev => ({
            ...prev,
            name: savedUser.username || savedUser.name || prev.name,
            phone: savedUser.mobile || prev.phone,
          }));
        }
      }
      
      const savedForm = sessionStorage.getItem(storageKey);
      if (savedForm) {
        setFormData(prev => ({...prev, ...JSON.parse(savedForm)}));
      }
    } catch (e) {
      console.error("Failed to parse from storage", e);
    }
  }, [storageKey]);

  useEffect(() => {
    sessionStorage.setItem(storageKey, JSON.stringify(formData));
  }, [formData, storageKey]);

  // Handle BFCache when user clicks back button from payment gateway
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setIsProcessing(false);
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const handleInputChange = (field: keyof typeof formData, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handlePincodeChange = async (value: string) => {
    handleInputChange("pincode", value)
    if (value.length === 6) {
      try {
        const res = await fetch(`https://api.postalpincode.in/pincode/${value}`)
        const data = await res.json()
        if (data && data[0] && data[0].Status === "Success" && data[0].PostOffice) {
          const fetchedPostOffices = data[0].PostOffice.map((po: any) => po.Name)
          setPostOffices(fetchedPostOffices)
          if (fetchedPostOffices.length > 0 && !fetchedPostOffices.includes(formData.post)) {
            handleInputChange("post", fetchedPostOffices[0])
          }
          if (data[0].PostOffice[0].District) {
            handleInputChange("district", data[0].PostOffice[0].District)
          }
        } else {
          setPostOffices([])
        }
      } catch (err) {
        console.error(err)
        setPostOffices([])
      }
    } else {
      setPostOffices([])
    }
  }


  const handlePurchase = async () => {
    setIsProcessing(true);
    try {
      const totalPrice = effectiveBasePrice.toFixed(2);

      const user = JSON.parse(localStorage.getItem("user") || "{}");

      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: isCart
            ? items!.map((i) => ({
                productId: i.productId,
                productName: i.name,
                productImage: i.image,
                price: i.price,
                quantity: i.quantity,
                variantSize: i.variantSize || "Standard",
              }))
            : [
                {
                  productId: effectiveProductId,
                  productName: effectiveProductName,
                  productImage: effectiveProductImage,
                  price: effectiveQuantity > 0 ? effectiveBasePrice / effectiveQuantity : effectiveBasePrice,
                  quantity: effectiveQuantity,
                  variantSize: product?.variantSize || "Standard",
                },
              ],
          productId: effectiveProductId,
          productName: effectiveProductName,
          productImage: effectiveProductImage,
          amount: Number(totalPrice),
          quantity: effectiveQuantity,
          status: "pending",
          shippingAddress: { ...formData },
          notes: formData.notes,
          user: user,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to save order to database");
      }

      const data = await response.json();
      if (data.order && data.order._id) {
        setConfirmedOrderId(data.order._id);
      }

      toast.success("Order placed successfully!");
      if (isCart && clearCart) {
        clearCart();
      }
      sessionStorage.removeItem(storageKey);
      if (product?.id) {
        sessionStorage.removeItem(`purchaseFormOpen_${product.id}`);
        sessionStorage.removeItem(`purchaseFormData_${product.id}`);
      }
      setIsSuccess(true);
      if (onSuccess) onSuccess();
      if (onClose) onClose();
      router.push(data.order?._id ? `/payment-success?orderId=${data.order._id}` : "/payment-success");
    } catch (error) {
      console.error(error);
      toast.error("Failed to process order. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  /* --- Razorpay Integration Commented Out as requested ---
  const handleRazorpayPayment = async () => {
    setIsProcessing(true)
    try {
      const basePrice = Number.parseFloat(String(product?.price || 0).replace(/[^\d.]/g, "")) * quantity
      const totalPrice = basePrice // No COD fee for online payment

      // 1. Create order on server
      const response = await fetch("/api/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: totalPrice,
          currency: "INR",
        }),
      })

      if (!response.ok) throw new Error("Failed to create order")
      const order = await response.json()

      // 2. Open Razorpay Checkout
      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        name: "KLITZO",
        description: `Purchase of ${product?.name}`,
        image: "/klitzo-logo.png",
        order_id: order.id,
        handler: async function (response: any) {
          // 3. Verify payment on server
          const verifyRes = await fetch("/api/razorpay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              orderDetails: {
                productId: product?.id,
                productName: product?.name,
                productImage: product?.image,
                amount: totalPrice,
                quantity: quantity,
                shippingAddress: { ...formData },
                user: JSON.parse(localStorage.getItem("user") || "{}")
              }
            }),
          })

          const verifyData = await verifyRes.json()

          if (verifyData.success) {
            toast.success("Payment successful!")
            setIsSuccess(true)
          } else {
            toast.error("Payment verification failed. Please contact support.")
          }
        },
        prefill: {
          name: formData.name,
          contact: formData.phone,
        },
        notes: {
          address: formData.address,
        },
        theme: {
          color: "#0d9488", // teal-600
        },
      }

      const rzp = new (window as any).Razorpay(options)
      rzp.on("payment.failed", function (response: any) {
        toast.error(response.error.description)
      })
      rzp.open()
    } catch (error: any) {
      console.error(error)
      toast.error("Something went wrong. Please try again.")
    } finally {
      setIsProcessing(false)
    }
  }
  */

  const handlePhonePePayment = async () => {
    setIsProcessing(true);
    try {
      const totalPrice = effectiveBasePrice;

      const response = await fetch("/api/phonepe/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: isCart
            ? items!.map((i) => ({
                productId: i.productId,
                productName: i.name,
                productImage: i.image,
                price: i.price,
                quantity: i.quantity,
                variantSize: i.variantSize || "Standard",
              }))
            : [
                {
                  productId: effectiveProductId,
                  productName: effectiveProductName,
                  productImage: effectiveProductImage,
                  price: effectiveQuantity > 0 ? effectiveBasePrice / effectiveQuantity : effectiveBasePrice,
                  quantity: effectiveQuantity,
                  variantSize: product?.variantSize || "Standard",
                },
              ],
          productId: effectiveProductId,
          productName: effectiveProductName,
          productImage: effectiveProductImage,
          amount: totalPrice,
          quantity: effectiveQuantity,
          shippingAddress: { ...formData },
          notes: formData.notes,
          user: JSON.parse(localStorage.getItem("user") || "{}"),
        }),
      });

      const data = await response.json();

      if (data.success && data.url) {
        if (onSuccess) onSuccess();
        // Redirect to PhonePe payment page
        window.location.href = data.url;
      } else {
        toast.error(data.error || "Failed to initiate payment");
        setIsProcessing(false);
      }
    } catch (error: any) {
      console.error(error);
      toast.error("Something went wrong. Please try again.");
      setIsProcessing(false);
    }
  };

  // All new fields are required except landmark
  const isFormValid =
    formData.name.trim() !== "" &&
    /^\d{10}$/.test(formData.phone.replace(/\D/g, "")) &&
    formData.address.trim() !== "" &&
    formData.place.trim() !== "" &&
    formData.post.trim() !== "" &&
    formData.district.trim() !== "" &&
    formData.pincode.trim() !== ""

  if (isSuccess) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() + 3);
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + 6);

    const formatOpts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
    const dateString = `${startDate.toLocaleDateString('en-IN', formatOpts)} to ${endDate.toLocaleDateString('en-IN', { ...formatOpts, year: 'numeric' })}`;

    return (
      <Card className="w-full max-w-2xl mx-auto overflow-hidden shadow-2xl">
        <CardHeader className="text-center relative bg-gradient-to-b from-teal-50 to-white pb-8 pt-12 border-b border-teal-100">
          {onClose && (
            <Button variant="ghost" size="icon" onClick={() => {
              sessionStorage.removeItem(storageKey);
              if (product?.id) {
                sessionStorage.removeItem(`purchaseFormOpen_${product.id}`);
                sessionStorage.removeItem(`purchaseFormData_${product.id}`);
              }
              onClose();
            }} className="absolute right-4 top-4 text-teal-700 hover:bg-teal-100">
              <X className="h-5 w-5" />
            </Button>
          )}
          <div className="mx-auto w-24 h-24 bg-teal-500 text-white flex items-center justify-center rounded-full mb-6 ring-8 ring-teal-50 shadow-lg shadow-teal-200">
            <svg className="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <CardTitle className="text-4xl font-black text-slate-800 tracking-tight">
            Order Confirmed!
          </CardTitle>
          <p className="text-teal-700 font-medium mt-3 text-lg">Thank you for your purchase.</p>
          {confirmedOrderId && (
            <p className="text-slate-500 font-bold mt-2">Order ID: #{confirmedOrderId.slice(-6).toUpperCase()}</p>
          )}
        </CardHeader>
        <CardContent className="space-y-8 pt-10 pb-12 px-8 text-center bg-white">
          <div className="bg-slate-50 p-8 rounded-3xl border border-slate-100 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-teal-400 to-blue-500"></div>
            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-3">Delivery within 3 to 6 days</h3>
            <p className="text-2xl font-black text-slate-800">{dateString}</p>
          </div>

          <Button
            className="w-full bg-slate-900 hover:bg-slate-800 text-white py-7 rounded-2xl font-bold text-lg shadow-xl shadow-slate-200 transition-all active:scale-[0.98]"
            onClick={() => {
              if (onClose) onClose();
              router.push("/my-orders");
            }}
          >
            Track My Order
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-2xl mx-auto">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" />
      <CardHeader className="text-center relative">
        {onClose && (
          <Button variant="ghost" size="icon" onClick={() => {
            sessionStorage.removeItem(storageKey);
            if (product?.id) {
              sessionStorage.removeItem(`purchaseFormOpen_${product.id}`);
              sessionStorage.removeItem(`purchaseFormData_${product.id}`);
            }
            onClose();
          }} className="absolute right-4 top-4 text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </Button>
        )}
        <CardTitle className="text-2xl font-bold text-slate-800 flex items-center justify-center gap-2">
          <ShoppingCart className="h-6 w-6 text-teal-600" />
          Complete Your Order
        </CardTitle>
        <p className="text-slate-600">Fill in your details to proceed with the order</p>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Order Summary */}
        <div className="bg-gradient-to-r from-teal-50 to-blue-50 p-4 rounded-xl border border-teal-100/70">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="font-bold text-slate-800 text-sm">Order Summary</h3>
            <span className="text-xs font-semibold text-teal-800 bg-teal-100/70 px-2 py-0.5 rounded-md border border-teal-200">
              {effectiveQuantity} {effectiveQuantity === 1 ? 'item' : 'items'}
            </span>
          </div>

          {isCart ? (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1 divide-y divide-teal-100/60">
              {items!.map((it) => (
                <div key={it.id} className="pt-2 first:pt-0 flex items-center gap-3">
                  <div className="w-12 h-12 bg-white rounded-lg p-1 border border-slate-100 flex items-center justify-center shrink-0">
                    <img src={it.image || "/placeholder.svg"} alt={it.name} className="max-h-full max-w-full object-contain" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{it.name}</p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      {it.variantSize && <span>Size: {it.variantSize}</span>}
                      <span>Qty: {it.quantity}</span>
                    </div>
                  </div>
                  <span className="text-xs font-black text-slate-900 shrink-0">
                    ₹{(it.price * it.quantity).toFixed(0)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <img
                src={effectiveProductImage}
                alt={effectiveProductName}
                className="w-14 h-14 object-contain rounded-lg bg-white p-1.5 shadow-xs border border-slate-100"
              />
              <div className="flex-1 min-w-0">
                <h4 className="font-bold text-xs sm:text-sm text-slate-800 truncate">{effectiveProductName}</h4>
                <p className="text-xs text-slate-600">Quantity: {effectiveQuantity}</p>
              </div>
            </div>
          )}

          <div className="mt-3 pt-2.5 border-t border-teal-200/50 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Price:</span>
            <div className="text-right">
              <span className="text-lg font-black text-teal-700">
                ₹{effectiveBasePrice.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Customer Information */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-3">
            <User className="h-5 w-5 text-teal-600" />
            <h3 className="text-lg font-semibold text-slate-800">Customer Information</h3>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="name">Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                placeholder="Enter your full name"
                className="mt-1"
                autoComplete="name"
              />
            </div>
            <div>
              <Label htmlFor="phone">Phone *</Label>
              <Input
                id="phone"
                value={formData.phone}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "");
                  if (val.length <= 10) handleInputChange("phone", val);
                }}
                placeholder="10 digit mobile number"
                maxLength={10}
                className="mt-1"
                type="tel"
                autoComplete="tel"
              />
            </div>
          </div>
        </div>

        {/* Delivery Address */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 mb-3">
            <MapPin className="h-5 w-5 text-teal-600" />
            <h3 className="text-lg font-semibold text-slate-800">Delivery Address</h3>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Label htmlFor="address">Address *</Label>
              <Input
                id="address"
                value={formData.address}
                onChange={(e) => handleInputChange("address", e.target.value)}
                placeholder="Address"
                className="mt-1"
                autoComplete="street-address"
              />
            </div>

            <div>
              <Label htmlFor="pincode">Pin code *</Label>
              <Input
                id="pincode"
                value={formData.pincode}
                onChange={(e) => handlePincodeChange(e.target.value)}
                placeholder="e.g., 680001"
                className="mt-1"
                type="number"
                autoComplete="postal-code"
              />
            </div>

            <div>
              <Label htmlFor="place">Place *</Label>
              <Input
                id="place"
                autoComplete="address-level2"
                value={formData.place}
                onChange={(e) => handleInputChange("place", e.target.value)}
                placeholder="Village / Town / Area"
                className="mt-1"
              />
            </div>

            <div>
              <Label htmlFor="post">Post Office *</Label>
              {postOffices.length > 0 ? (
                <select
                  id="post"
                  value={formData.post}
                  onChange={(e) => handleInputChange("post", e.target.value)}
                  className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 mt-1"
                >
                  <option value="">Select Post Office</option>
                  {postOffices.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              ) : (
                <Input
                  id="post"
                  value={formData.post}
                  onChange={(e) => handleInputChange("post", e.target.value)}
                  placeholder="Post Office"
                  className="mt-1"
                />
              )}
            </div>

            <div>
              <Label htmlFor="district">District *</Label>
              <Input
                id="district"
                value={formData.district}
                onChange={(e) => handleInputChange("district", e.target.value)}
                placeholder="District"
                className="mt-1"
                autoComplete="address-level1"
              />
            </div>

            <div className="md:col-span-2">
              <Label htmlFor="landmark">Landmark (Optional)</Label>
              <Input
                id="landmark"
                value={formData.landmark}
                onChange={(e) => handleInputChange("landmark", e.target.value)}
                placeholder="Nearby landmark"
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="notes">Additional Notes (Optional)</Label>
            <Input
              id="notes"
              value={formData.notes}
              onChange={(e) => handleInputChange("notes", e.target.value)}
              placeholder="Any special instructions, alternate phone, delivery time preference..."
              className="mt-1"
            />
          </div>
        </div>

        {/* Payment Method Option */}
        <div className="space-y-3">
          <Label className="text-base font-semibold text-slate-800">Payment Method</Label>
          <div className="grid gap-3">
            {/* Prepaid Option */}
            <label 
              className={`flex items-center p-4 border rounded-xl cursor-pointer transition-all duration-200 ${
                formData.isPrepaid 
                  ? "border-purple-500 bg-purple-50 ring-1 ring-purple-500" 
                  : "border-slate-200 bg-white hover:border-purple-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-center h-5">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="prepaid"
                  checked={formData.isPrepaid}
                  onChange={() => handleInputChange("isPrepaid", true)}
                  className="w-5 h-5 text-purple-600 bg-white border-gray-300 focus:ring-purple-500 cursor-pointer"
                />
              </div>
              <div className="ml-4 flex-1">
                <span className="block text-base font-bold text-slate-900">UPI, Wallets or Cards</span>
                <span className="block text-sm text-purple-700 font-medium mt-0.5">Secure payment via PhonePe</span>
              </div>
              <div className="ml-3 hidden sm:block">
                <CreditCard className={`h-7 w-7 ${formData.isPrepaid ? 'text-purple-600' : 'text-slate-400'}`} />
              </div>
            </label>

            {/* COD Option */}
            <label 
              className={`flex items-center p-4 border rounded-xl cursor-pointer transition-all duration-200 ${
                !formData.isPrepaid 
                  ? "border-teal-500 bg-teal-50 ring-1 ring-teal-500" 
                  : "border-slate-200 bg-white hover:border-teal-200 hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-center h-5">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="cod"
                  checked={!formData.isPrepaid}
                  onChange={() => handleInputChange("isPrepaid", false)}
                  className="w-5 h-5 text-teal-600 bg-white border-gray-300 focus:ring-teal-500 cursor-pointer"
                />
              </div>
              <div className="ml-4 flex-1">
                <span className="block text-base font-bold text-slate-900">Cash on Delivery</span>
                <span className="block text-sm text-slate-500 mt-0.5">Pay when you receive the product</span>
              </div>
              <div className="ml-3 hidden sm:block">
                <ShoppingBag className={`h-7 w-7 ${!formData.isPrepaid ? 'text-teal-600' : 'text-slate-400'}`} />
              </div>
            </label>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-4 pt-4">
          {/* Razorpay Button - Commented out */}
          {/* 
          <Button
            onClick={handleRazorpayPayment}
            disabled={!isFormValid || isProcessing}
            className="hidden flex-1 bg-gradient-to-r from-teal-500 to-teal-700 hover:from-teal-600 hover:to-teal-800 text-white py-3 text-lg rounded-full shadow-lg hover:shadow-xl transform hover:scale-[1.02] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
          >
            {isProcessing ? (
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            ) : (
              <CreditCard className="mr-2 h-5 w-5" />
            )}
            Pay Online (Prepaid)
          </Button>
          */}

          {formData.isPrepaid ? (
            <Button
              onClick={handlePhonePePayment}
              disabled={!isFormValid || isProcessing}
              className="w-full bg-purple-600 hover:bg-purple-700 text-white py-6 text-lg rounded-full shadow-lg hover:shadow-xl transform hover:scale-[1.02] transition-all duration-300 font-bold flex items-center justify-center gap-2"
            >
              {isProcessing ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <CreditCard className="h-6 w-6" />
              )}
              Pay Securely via PhonePe
            </Button>
          ) : (
            <Button
              onClick={handlePurchase}
              disabled={!isFormValid || isProcessing}
              className="w-full bg-gradient-to-r from-teal-500 to-teal-700 hover:from-teal-600 hover:to-teal-800 text-white py-6 text-lg rounded-full shadow-lg hover:shadow-xl transform hover:scale-[1.02] transition-all duration-300 font-bold flex items-center justify-center gap-2"
            >
              {isProcessing ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <ShoppingBag className="h-6 w-6" />
              )}
              Complete COD Order
            </Button>
          )}
        </div>

        <div className="text-center text-sm text-slate-500 bg-slate-50 p-4 rounded-lg mt-4">
          <p>🔒 Your information is secure and will only be used to process your order.</p>
          {!formData.isPrepaid && <p>🚚 Payment will be collected upon delivery.</p>}
          {formData.isPrepaid && <p>⚡ You will be redirected to PhonePe for secure payment.</p>}
        </div>
      </CardContent>
    </Card>
  )
}