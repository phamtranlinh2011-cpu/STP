export const MATERIAL_CATEGORIES = [
  "Giáo trình",
  "Đề thi & Ôn tập",
  "Slide & Ghi chú",
  "Lập trình",
  "Kỹ năng",
  "Khác",
];

export const MATERIAL_FORMATS = [
  "PDF / Drive",
  "Slide",
  "Ghi chú",
  "Source code",
  "Link",
  "Tham khảo",
  "Ảnh / Video",
];

const MATERIAL_EN_LABELS = {
  "Giáo trình": "Textbooks",
  "Đề thi & Ôn tập": "Exams & Revision",
  "Slide & Ghi chú": "Slides & Notes",
  "Lập trình": "Programming",
  "Kỹ năng": "Skills",
  "Khác": "Other",
  "PDF / Drive": "PDF / Drive",
  "Slide": "Slides",
  "Ghi chú": "Notes",
  "Source code": "Source code",
  "Link": "Link",
  "Tham khảo": "Reference",
  "Ảnh / Video": "Image / Video",
  "Video / Tham khảo": "Video / References",
  "Tài liệu tham khảo": "Reference material",
};

export function localizeMaterialLabel(value, isEn) {
  if (!isEn) return value;
  return MATERIAL_EN_LABELS[value] || value;
}
