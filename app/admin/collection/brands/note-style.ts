import {
  Gift,
  MapPin,
  MessageCircle,
  Store,
  Ticket,
  GlassWater,
  Sparkles,
  Handshake,
} from "lucide-react";
export function noteStyle(topic: string) {
  switch (topic) {
    case "领取攻略":
      return { Icon: MessageCircle, color: "#1973b2" };
    case "联名合作":
      return { Icon: Handshake, color: "#258899" };
    case "周边文创":
      return { Icon: Gift, color: "#a67b27" };
    case "城市限定":
      return { Icon: MapPin, color: "#67579b" };
    case "福利互动":
    case "价格优惠":
      return { Icon: Ticket, color: "#a15c4d" };
    case "产品上新":
    case "产品风味":
    case "冷热喝法":
      return { Icon: GlassWater, color: "#4e815c" };
    case "门店活动":
      return { Icon: Store, color: "#497a9e" };
    default:
      return { Icon: Sparkles, color: "#53758e" };
  }
}
