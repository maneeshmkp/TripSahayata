"use client"

import { userInitials } from "./navConfig"

export default function UserAvatar({ user, className = "h-11 w-11" }) {
  if (user?.avatarUrl) {
    return <img src={user.avatarUrl} alt="" className={`${className} rounded-full object-cover`} />
  }
  return (
    <span className={`${className} inline-flex items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary`}>
      {userInitials(user)}
    </span>
  )
}
